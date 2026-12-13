import * as THREE from "three";

const BUILD_POSITION = new THREE.Vector3(-16.3, 0, -10);
const ROLLER_POSITION = new THREE.Vector3(16.3, 0, 0);
const ROLLER_SLOTS = [-2, 0, 2].flatMap(z =>
  [-0.85, 0.85].map(x => new THREE.Vector3(ROLLER_POSITION.x + x, 0.18, z)),
);
const INTERACTION_DISTANCE = 3;
const DECK_HALF_WIDTH = 1.6;
const DECK_HALF_DEPTH = 1.105;
const DECK_HEIGHT = 0.76;
const PLAYER_GROUND_Y = 0.935;

const FEEDBACK = {
  wood: ["There is no platform yet. Wood provides a rigid surface to stand on.", "Bring a wood plank to the raft outline."],
  foam: ["The raft sits too low. Foam traps air and adds buoyancy.", "Add foam beneath the platform."],
  uneven: ["The raft tips. Uneven flotation supports the sides differently.", "Try distributing the foam evenly between the two sides."],
  rope: ["The pieces separate. Rope holds the platform and flotation together.", "Add rope to bind the raft."],
  metal: ["The gem cannot be secured. A bracket holds it in place.", "Bring a metal sheet to make a central bracket."],
  gem: ["The bracket is empty. The gem needs a secure place for the trip.", "Collect the glowing gem from its pedestal."],
  weight: ["The raft is unstable. Weight on one side makes it tip.", "Both players should board and balance their positions."],
  rollers: ["The raft is hard to move. Rollers reduce friction compared with sliding.", "Bring all six logs to the path between the docks."],
  orientation: ["The raft cannot roll smoothly. The logs must turn as the raft moves.", "Try rotating the logs across the direction of travel."],
};

export function evaluateRaft(parts, sides) {
  if (!parts.wood) return "wood";
  if (parts.foamLeft.length + parts.foamRight.length < 2) return "foam";
  if (parts.foamLeft.length !== 1 || parts.foamRight.length !== 1) return "uneven";
  if (!parts.rope) return "rope";
  if (!parts.metal) return "metal";
  if (!parts.gem) return "gem";
  if (sides.length !== 2 || sides[0] === sides[1]) return "weight";
  return "stable";
}

export function evaluateRollers(slots) {
  if (slots.length !== ROLLER_SLOTS.length || slots.some(slot => !slot)) return "rollers";
  return slots.every(slot => slot.orientation === "across") ? "ready" : "orientation";
}

export default class RaftPuzzle {
  constructor(room, jewel, destination, ui) {
    this.room = room;
    this.materials = room.materials;
    this.ui = ui;
    this.destination = destination;
    this.parts = { wood: null, foamLeft: [], foamRight: [], metal: null, rope: null, gem: null };
    this.boarded = new Map();
    this.walkingOnSurface = new Set();
    this.docks = room.scene.children.filter(object => object.userData.walkableDock);
    this.selections = new Map();
    this.foamSide = new Map();
    this.logOrientation = new Map();
    this.rollerSelections = new Map();
    this.rollers = Array(ROLLER_SLOTS.length).fill(null);
    this.pushers = new Set();
    this.stage = "build";
    this.validated = false;
    this.failure = null;
    this.hintLevel = 0;
    this.testAnimation = null;
    this.travel = null;

    this.raft = new THREE.Group();
    this.raft.name = "cooperative-raft";
    this.raft.userData.noPlayerCollision = true;
    this.raft.position.copy(BUILD_POSITION);
    room.scene.add(this.raft);
    this.createVisuals();

    const previewGeometry = new THREE.CylinderGeometry(0.16, 0.18, 1.7, 16);
    this.logPreviews = [0xff7070, 0x71b9ff].map((color, index) => {
      const preview = new THREE.Mesh(previewGeometry, new THREE.MeshBasicMaterial({
        color, transparent: true, opacity: 0.65, depthTest: false, depthWrite: false,
      }));
      preview.name = `log-placement-preview-${index + 1}`;
      preview.renderOrder = 10;
      preview.userData.noPlayerCollision = true;
      preview.visible = false;
      room.scene.add(preview);
      return preview;
    });
    this.logHighlights = [0xff7070, 0x71b9ff].map(color => {
      const highlight = new THREE.Box3Helper(new THREE.Box3(), color);
      highlight.userData.noPlayerCollision = true;
      highlight.material.depthTest = false;
      highlight.material.depthWrite = false;
      highlight.renderOrder = 11;
      highlight.visible = false;
      room.scene.add(highlight);
      return highlight;
    });

    this.materials.register(jewel, "gem");
    this.updateUI();
  }

  createVisuals() {
    const makeBox = (size, color, position) => {
      const object = new THREE.Mesh(
        new THREE.BoxGeometry(...size),
        new THREE.MeshStandardMaterial({ color, roughness: 0.8 }),
      );
      object.position.set(...position);
      object.castShadow = true;
      this.raft.add(object);
      return object;
    };
    this.platform = new THREE.Group();
    this.raft.add(this.platform);
    for (let i = 0; i < 6; i++) {
      const plank = makeBox([3.2, 0.18, 0.36], 0xb47c43, [0, 0.67, (i - 2.5) * 0.37]);
      this.platform.add(plank);
    }
    for (const x of [-1.05, 1.05]) {
      const standingSpot = makeBox([0.55, 0.025, 0.55], 0xf0d18a, [x, 0.78, 0]);
      this.platform.add(standingSpot);
    }
    this.foamVisuals = { left: [], right: [] };
    for (const [side, x] of [["left", -1.05], ["right", 1.05]]) {
      for (let i = 0; i < 4; i++) {
        this.foamVisuals[side].push(makeBox([0.72, 0.28, 1.8], 0xe7eee4, [x, 0.48 - i * 0.12, 0]));
      }
    }
    this.bracket = makeBox([0.65, 0.14, 0.65], 0x8997a3, [0, 0.83, 0]);
    this.ropes = [-1.05, 1.05].map(x => makeBox([0.12, 0.08, 2.2], 0xd6b57a, [x, 0.79, 0]));
    this.testWater = new THREE.Mesh(
      new THREE.CircleGeometry(2.4, 40),
      new THREE.MeshBasicMaterial({ color: 0x408aaa, transparent: true, opacity: 0.5, side: THREE.DoubleSide }),
    );
    this.testWater.rotation.x = -Math.PI / 2;
    this.testWater.position.set(BUILD_POSITION.x, 0.03, BUILD_POSITION.z);
    this.testWater.visible = false;
    this.testWater.userData.noPlayerCollision = true;
    this.room.scene.add(this.testWater);
    this.refreshVisuals();
  }

  refreshVisuals() {
    this.platform.visible = Boolean(this.parts.wood);
    for (const [side, key] of [["left", "foamLeft"], ["right", "foamRight"]]) {
      this.foamVisuals[side].forEach((mesh, i) => { mesh.visible = i < this.parts[key].length; });
    }
    this.bracket.visible = Boolean(this.parts.metal);
    this.ropes.forEach(rope => { rope.visible = Boolean(this.parts.rope); });
  }

  setFeedback(message, visible = false) {
    this.ui.feedback.hidden = !visible;
    if (visible) {
      this.ui.feedback.textContent = message;
      this.feedbackTime = 8;
    }
  }

  near(player, position, distance = INTERACTION_DISTANCE) {
    return Math.hypot(player.mesh.position.x - position.x, player.mesh.position.z - position.z) <= distance;
  }

  getPlayers() {
    return [this.room.player1, this.room.player2];
  }

  invalidate() {
    this.validated = false;
    this.failure = null;
    this.hintLevel = 0;
    this.testAnimation = null;
    this.raft.rotation.z = 0;
    this.raft.position.y = 0;
    this.testWater.visible = false;
    this.refreshVisuals();
  }

  installedOptions() {
    const options = [{ label: "board the raft", item: null }];
    for (const [key, name] of [["wood", "wood platform"], ["metal", "metal bracket"], ["rope", "rope"], ["gem", "gem"]]) {
      if (this.parts[key]) options.push({ label: `remove ${name}`, item: this.parts[key], key });
    }
    for (const [key, name] of [["foamLeft", "left foam"], ["foamRight", "right foam"]]) {
      this.parts[key].forEach(item => options.push({ label: `remove ${name}`, item, key }));
    }
    return options;
  }

  selectedOption(player) {
    const options = this.installedOptions();
    return options[(this.selections.get(player) || 0) % options.length];
  }

  selectedFoamSide(player) {
    return this.foamSide.get(player) ||
      (this.parts.foamLeft.length <= this.parts.foamRight.length ? "left" : "right");
  }

  rollerOptions(player) {
    const logs = this.materials.nearby(player, "log");
    return this.rollersReady && this.near(player, this.raft.position)
      ? ["push", ...logs] : logs;
  }

  selectedRollerOption(player, options) {
    const selected = this.rollerSelections.get(player);
    return options.includes(selected) ? selected : options[0];
  }

  orientLog(object, orientation) {
    object.rotation.set(orientation === "along" ? Math.PI / 2 : 0, 0, orientation === "across" ? Math.PI / 2 : 0);
  }

  cycle(player) {
    if (this.travel || this.testAnimation) return;
    const held = this.materials.carried.get(player);
    if (this.boarded.has(player)) {
      this.boarded.set(player, -this.boarded.get(player));
      this.invalidate();
      this.setFeedback("Try the weight test with the players on opposite sides.");
    } else if (held?.label === "foam plank" && this.stage === "build") {
      this.foamSide.set(player, this.selectedFoamSide(player) === "right" ? "left" : "right");
    } else if (held?.label === "log" && this.stage === "rollers") {
      this.logOrientation.set(player, this.logOrientation.get(player) === "across" ? "along" : "across");
    } else if (!held && this.stage === "rollers") {
      const options = this.rollerOptions(player);
      if (options.length > 1) {
        const selected = this.selectedRollerOption(player, options);
        this.rollerSelections.set(player, options[(options.indexOf(selected) + 1) % options.length]);
      }
    } else if (!held && this.stage === "build" && this.near(player, this.raft.position)) {
      this.selections.set(player, (this.selections.get(player) || 0) + 1);
    }
    this.updateUI();
  }

  placePart(player, item) {
    const keys = { "wood plank": "wood", "metal sheet": "metal", rope: "rope", gem: "gem" };
    const key = item.label === "foam plank"
      ? (this.selectedFoamSide(player) === "right" ? "foamRight" : "foamLeft")
      : keys[item.label];
    if (!key) return false;
    if (!Array.isArray(this.parts[key]) && this.parts[key]) {
      this.setFeedback(`That ${item.label} position is occupied. Use Q or N to select an installed piece to remove.`, true);
      return true;
    }
    if (Array.isArray(this.parts[key])) {
      this.parts[key].push(item);
      this.foamSide.set(player, key === "foamLeft" ? "right" : "left");
    } else {
      this.parts[key] = item;
    }
    this.materials.carried.delete(player);
    item.heldBy = this;
    this.raft.attach(item.object);
    item.object.position.set(0, 1.25, 0);
    item.object.visible = key === "gem";
    this.invalidate();
    this.setFeedback(`${item.label} added. Test your design when you are ready.`);
    return true;
  }

  removePart(player, option) {
    if (Array.isArray(this.parts[option.key])) {
      const pieces = this.parts[option.key];
      pieces.splice(pieces.indexOf(option.item), 1);
    } else {
      this.parts[option.key] = null;
    }
    this.materials.pickUp(player, option.item);
    this.selections.set(player, 0);
    this.invalidate();
    this.setFeedback(`${option.item.label} removed. You can place it again.`);
  }

  board(player, index) {
    if (!this.parts.wood) {
      this.setFeedback("Add a wood platform before boarding.", true);
      return;
    }
    this.boarded.set(player, index === 0 ? -1 : 1);
    this.invalidate();
    this.setFeedback("You are aboard. Q / N switches your standing side; E / M steps off.");
  }

  interact(player, index) {
    if (!player || this.travel || this.testAnimation || this.stage === "complete") return;
    const held = this.materials.carried.get(player);
    if (this.boarded.has(player)) {
      this.boarded.delete(player);
      player.mesh.position.set(
        THREE.MathUtils.clamp(this.raft.position.x + (index === 0 ? -2.3 : 2.3), -17.5, 17.5),
        0.935, this.raft.position.z + 1.7,
      );
      this.syncPlayer(player);
      this.invalidate();
      this.setFeedback("Player stepped off the raft.");
    } else if (this.stage === "build" && held && this.near(player, this.raft.position) && held.label !== "log") {
      this.placePart(player, held);
    } else if (this.stage === "build" && !held && !this.materials.nearest(player) && this.near(player, this.raft.position)) {
      const option = this.selectedOption(player);
      if (option.item) this.removePart(player, option);
      else this.board(player, index);
    } else if (this.stage === "rollers" && held?.label === "log" && this.near(player, ROLLER_POSITION, 4)) {
      this.placeRoller(player, held);
    } else if (this.stage === "rollers" && !held && this.rollerOptions(player).length) {
      const options = this.rollerOptions(player);
      const selected = this.selectedRollerOption(player, options);
      if (selected === "push") {
        this.pushers.add(player);
        if (this.pushers.size === 2) this.startRolling();
        else this.setFeedback(`Player ${index + 1} is ready to push. The other player should join them.`);
      } else {
        if (selected.rollerSlot !== undefined) {
          this.rollers[selected.rollerSlot] = null;
          delete selected.rollerSlot;
          selected.object.userData.noPlayerCollision = false;
          this.rollersReady = false;
          this.pushers.clear();
        }
        this.materials.pickUp(player, selected);
        this.rollerSelections.delete(player);
      }
    } else if (this.stage === "second-board" && !held && this.near(player, this.raft.position)) {
      this.board(player, index);
    } else if (this.stage === "delivery" && held?.label === "gem" && this.near(player, this.destination.position, 2.8)) {
      this.deliverGem(player, held);
    } else if (this.stage === "delivery" && !held && this.parts.gem && this.near(player, this.raft.position)) {
      const gem = this.parts.gem;
      this.parts.gem = null;
      this.materials.pickUp(player, gem);
      this.setFeedback("Carry the gem to the destination pedestal and press your action key.");
    } else {
      this.materials.interact(player);
    }
    this.updateUI();
  }

  placeRoller(player, item) {
    const slot = this.rollers.findIndex(roller => !roller);
    if (slot < 0) {
      this.setFeedback("All six roller positions are filled. Pick up a log to change it.", true);
      return;
    }
    const orientation = this.logOrientation.get(player) || "along";
    this.room.scene.attach(item.object);
    item.object.position.copy(ROLLER_SLOTS[slot]);
    this.orientLog(item.object, orientation);
    item.object.userData.noPlayerCollision = true;
    item.object.updateWorldMatrix(true, true);
    item.bounds.setFromObject(item.object);
    item.heldBy = null;
    item.rollerSlot = slot;
    this.materials.carried.delete(player);
    this.rollers[slot] = { item, orientation };
    this.rollersReady = false;
    this.pushers.clear();
    this.setFeedback("Log placed. Test the roller path with T.");
  }

  testOrContinue() {
    if (this.travel || this.testAnimation || this.stage === "complete") return;
    if (this.stage === "build") {
      if (this.validated) {
        this.startCrossing(1);
        return;
      }
      const result = evaluateRaft(this.parts, [...this.boarded.values()]);
      this.testAnimation = { result, time: 0 };
      this.testWater.visible = true;
      this.failure = result === "stable" ? null : result;
      this.hintLevel = 0;
      this.validated = result === "stable";
      this.setFeedback(result === "stable"
        ? "The raft floats steadily! Both players are balanced. Press T again to launch."
        : FEEDBACK[result][0], true);
    } else if (this.stage === "rollers") {
      const result = evaluateRollers(this.rollers);
      this.rollersReady = result === "ready";
      this.failure = this.rollersReady ? null : result;
      this.hintLevel = 0;
      this.setFeedback(this.rollersReady
        ? "The logs can roll! Rolling usually takes less force than sliding. Both players press E / M near the raft to push."
        : FEEDBACK[result][0], true);
    } else if (this.stage === "second-board") {
      const sides = [...this.boarded.values()];
      if (sides.length !== 2 || sides[0] === sides[1]) {
        this.failure = "weight";
        this.setFeedback(FEEDBACK.weight[0], true);
      } else {
        this.startCrossing(2);
      }
    } else if (this.stage === "delivery") {
      this.setFeedback("Take the gem from the raft and carry it to the destination pedestal.", true);
    }
    this.updateUI();
  }

  showHint() {
    if (this.failure) {
      this.hintLevel = Math.min(this.hintLevel + 1, 2);
      const extra = {
        foam: "Place one foam plank on each side under the platform.",
        uneven: "Use one foam plank on the left and one on the right.",
        weight: "Player 1 and player 2 must stand on opposite sides of the gem.",
        orientation: "The path runs front to back; turn each log left to right with Q or N before placing it.",
      };
      this.setFeedback(this.hintLevel === 2 && extra[this.failure] ? extra[this.failure] : FEEDBACK[this.failure][1], true);
    } else if (this.stage === "build") {
      this.setFeedback("Collect materials with E / M. Bring them to the workbench and press E / M again.", true);
    } else if (this.stage === "rollers") {
      this.setFeedback("Bring all six logs between the docks. Q / N rotates a carried log; its preview shows where it will go.", true);
    } else if (this.stage === "second-board") {
      this.setFeedback("Both players board the raft on opposite sides, then press T to launch.", true);
    } else if (this.stage === "delivery") {
      this.setFeedback("Pick up the gem at the raft, then take it to the pedestal on this island.", true);
    }
  }

  startCrossing(number) {
    const first = number === 1;
    const points = first
      ? [this.raft.position.clone(), new THREE.Vector3(-16.3, 0, -5.5), new THREE.Vector3(16.3, 0, -5.5), new THREE.Vector3(16.3, 0, -1.8)]
      : [this.raft.position.clone(), new THREE.Vector3(16.3, 0, 5.5), new THREE.Vector3(-16.3, 0, 5.5), new THREE.Vector3(-16.3, 0, 10)];
    this.travel = { kind: first ? "first" : "second", points, segment: 0, elapsed: 0 };
    this.stage = "travel";
    this.setFeedback(first ? "The current carries the raft toward the middle island." : "The current carries the raft toward the final dock.");
  }

  startRolling() {
    this.travel = {
      kind: "rolling",
      points: [this.raft.position.clone(), new THREE.Vector3(ROLLER_POSITION.x, 0, 1.8)],
      segment: 0,
      elapsed: 0,
    };
    this.stage = "travel";
    this.setFeedback("Together, the players push the raft over the rolling logs.");
  }

  finishTravel(kind) {
    this.travel = null;
    this.raft.rotation.z = 0;
    this.raft.position.y = 0;
    if (kind === "first" || kind === "second") {
      this.getPlayers().forEach((player, index) => {
        player.mesh.position.set(
          THREE.MathUtils.clamp(this.raft.position.x + (index === 0 ? -2 : 2), -17.5, 17.5),
          PLAYER_GROUND_Y, kind === "first" ? -0.5 : 10.5,
        );
        this.syncPlayer(player);
      });
      this.boarded.clear();
    }
    if (kind === "first") {
      this.stage = "rollers";
      this.setFeedback("Bring all six scattered logs between the docks, then test the path with T.");
    } else if (kind === "rolling") {
      this.stage = "second-board";
      this.setFeedback("The raft reached the second dock. Both players board on opposite sides, then press T.");
    } else {
      this.stage = "delivery";
      this.setFeedback("Take the gem from the raft and deliver it to the pedestal.");
    }
    this.updateUI();
  }

  deliverGem(player, item) {
    this.materials.carried.delete(player);
    item.heldBy = this;
    this.destination.attach(item.object);
    item.object.position.set(0, 2, 0);
    this.destination.getObjectByName("third-island-gem-indicator").material.emissiveIntensity = 1.6;
    this.destination.getObjectByName("third-island-gem-light").intensity = 8;
    this.stage = "complete";
    const position = this.destination.getWorldPosition(new THREE.Vector3());
    this.boarded.clear();
    this.walkingOnSurface.clear();
    this.getPlayers().forEach((current, index) => {
      current.mesh.position.set(position.x + (index === 0 ? -1.6 : 1.6), PLAYER_GROUND_Y, position.z);
      this.syncPlayer(current);
    });
    this.room.startEscape();
    this.setFeedback("Gem delivered! Balanced flotation and rolling helped the team cross.", true);
    this.updateUI();
  }

  syncPlayer(player) {
    if (player.body && this.room.physicsEngine) this.room.syncPlayerPosition(player);
  }

  updateWalkingPlayers() {
    for (const player of this.getPlayers()) {
      if (!player) continue;
      if (this.boarded.has(player)) {
        this.walkingOnSurface.delete(player);
        continue;
      }

      const position = player.mesh.position;
      let surfaceY = null;
      for (const dock of this.docks) {
        const { halfWidth, halfDepth, height } = dock.userData.walkableDock;
        if (Math.abs(position.x - dock.position.x) <= halfWidth &&
            Math.abs(position.z - dock.position.z) <= halfDepth) {
          surfaceY = dock.position.y + height;
          break;
        }
      }
      const x = position.x - this.raft.position.x;
      const z = position.z - this.raft.position.z;
      const onDeck = this.parts.wood && !this.travel &&
        Math.abs(x) <= DECK_HALF_WIDTH && Math.abs(z) <= DECK_HALF_DEPTH;
      if (onDeck) {
        const angle = this.raft.rotation.z;
        const deckY = this.raft.position.y + x * Math.tan(angle) + DECK_HEIGHT / Math.cos(angle);
        surfaceY = surfaceY === null ? deckY : Math.max(surfaceY, deckY);
      }
      if (surfaceY !== null) {
        const height = surfaceY + PLAYER_GROUND_Y;
        this.walkingOnSurface.add(player);
        if (position.y !== height) {
          position.y = height;
          this.syncPlayer(player);
        }
      } else if (this.walkingOnSurface.delete(player)) {
        position.y = PLAYER_GROUND_Y;
        this.syncPlayer(player);
      }
    }
  }

  update(delta) {
    if (this.stage === "rollers" && this.pushers.size) {
      for (const player of this.pushers) {
        if (!this.near(player, this.raft.position)) this.pushers.delete(player);
      }
    }
    if (!this.ui.feedback.hidden) {
      this.feedbackTime -= delta;
      if (this.feedbackTime <= 0) this.ui.feedback.hidden = true;
    }
    if (this.testAnimation) {
      const test = this.testAnimation;
      test.time += delta;
      const wave = Math.sin(test.time * 7);
      if (test.result === "foam") this.raft.position.y = -0.45 * Math.min(test.time, 1);
      if (test.result === "uneven") this.raft.rotation.z = 0.24 * Math.min(test.time, 1);
      if (test.result === "weight") this.raft.rotation.z = wave * 0.13;
      if (test.result === "stable") this.raft.position.y = 0.06 * wave;
      if (test.result === "rope") {
        this.foamVisuals.left[0].position.x = -1.05 - 0.45 * Math.min(test.time, 1);
        this.foamVisuals.right[0].position.x = 1.05 + 0.45 * Math.min(test.time, 1);
      }
      if (test.time >= 3) {
        this.testAnimation = null;
        this.raft.position.y = 0;
        this.raft.rotation.z = 0;
        this.foamVisuals.left[0].position.x = -1.05;
        this.foamVisuals.right[0].position.x = 1.05;
        this.testWater.visible = false;
      }
    }
    if (this.travel) {
      const travel = this.travel;
      const from = travel.points[travel.segment];
      const to = travel.points[travel.segment + 1];
      const duration = Math.max(from.distanceTo(to) / (travel.kind === "rolling" ? 1 : 5), 0.5);
      travel.elapsed += delta;
      this.raft.position.lerpVectors(from, to, Math.min(travel.elapsed / duration, 1));
      this.raft.position.y = 0.04 * Math.sin(travel.elapsed * 5);
      if (travel.kind === "rolling") {
        this.rollers.forEach(slot => slot.item.object.rotateY(delta * 2));
        this.getPlayers().forEach((player, index) => {
          player.mesh.position.set(
            THREE.MathUtils.clamp(this.raft.position.x + (index === 0 ? -2 : 2), -17.5, 17.5),
            PLAYER_GROUND_Y, this.raft.position.z,
          );
          this.syncPlayer(player);
        });
      }
      if (travel.elapsed >= duration) {
        travel.segment++;
        travel.elapsed = 0;
        if (travel.segment === travel.points.length - 1) this.finishTravel(travel.kind);
      }
    }
    this.raft.updateWorldMatrix(true, false);
    for (const [player, side] of this.boarded) {
      const position = this.raft.localToWorld(new THREE.Vector3(side * 1.05, 1.68, 0));
      player.mesh.position.copy(position);
      this.syncPlayer(player);
    }
    this.updateWalkingPlayers();
    this.updateUI();
  }

  updateUI() {
    this.getPlayers().forEach((player, index) => {
      if (!player) return;
      const key = index === 0 ? "E" : "M";
      const choose = index === 0 ? "Q" : "N";
      const held = this.materials.carried.get(player);
      const preview = this.logPreviews[index];
      const highlight = this.logHighlights[index];
      preview.visible = false;
      highlight.visible = false;
      const options = this.stage === "rollers" && !held ? this.rollerOptions(player) : [];
      const selected = this.selectedRollerOption(player, options);
      if (this.stage === "rollers" && held?.label === "log") {
        const orientation = this.logOrientation.get(player) || "along";
        this.orientLog(held.object, orientation);
        const slot = this.rollers.findIndex(roller => !roller);
        if (slot >= 0 && !this.travel && this.near(player, ROLLER_POSITION, 4)) {
          preview.position.copy(ROLLER_SLOTS[slot]);
          this.orientLog(preview, orientation);
          preview.visible = true;
        }
      } else if (options.length > 1 && selected !== "push" && !this.travel) {
        highlight.box.copy(selected.bounds).expandByScalar(0.06);
        highlight.visible = true;
      }
      let action = "";
      if (this.travel || this.stage === "complete") {
        action = "";
      } else if (this.boarded.has(player)) {
        action = `${key}: step off | ${choose}: switch to ${this.boarded.get(player) < 0 ? "right" : "left"} side | T: test / continue`;
      } else if (held) {
        if (this.stage === "build" && this.near(player, this.raft.position) && held.label !== "log") {
          action = `${key}: place ${held.label}`;
          if (held.label === "foam plank") action += ` on ${this.selectedFoamSide(player)} | ${choose}: change side`;
        } else if (this.stage === "rollers" && held.label === "log" && this.near(player, ROLLER_POSITION, 4)) {
          action = `${key}: place log (${this.logOrientation.get(player) || "along"}) | ${choose}: rotate`;
        } else if (this.stage === "delivery" && held.label === "gem" && this.near(player, this.destination.position, 2.8)) {
          action = `${key}: deliver gem`;
        } else {
          action = `${key}: drop ${held.label}`;
          if (held.label === "foam plank" && this.stage === "build") action += ` | ${choose}: choose side`;
          if (held.label === "log" && this.stage === "rollers") action += ` | ${choose}: rotate`;
        }
      } else if (this.stage === "build" && !this.materials.nearest(player) && this.near(player, this.raft.position)) {
        action = `${key}: ${this.selectedOption(player).label} | ${choose}: choose action | T: test | H: hint`;
      } else if (this.stage === "rollers" && options.length) {
        action = selected === "push"
          ? (this.pushers.has(player) ? "Ready to push; waiting for the other player" : `${key}: help push`)
          : `${key}: pick up log`;
        if (options.length > 1) action += ` | ${choose}: choose log / action`;
      } else if (this.stage === "second-board" && this.near(player, this.raft.position)) {
        action = `${key}: board the raft`;
      } else if (this.stage === "delivery" && this.parts.gem && this.near(player, this.raft.position)) {
        action = `${key}: take the gem`;
      } else if (this.stage === "rollers" && this.near(player, ROLLER_POSITION, 4)) {
        const item = this.materials.nearest(player);
        action = item ? `${key}: pick up ${item.label} | T: test logs | H: hint` : "T: test logs | H: hint";
      } else {
        const item = this.materials.nearest(player);
        if (item) action = `${key}: pick up ${item.label}`;
      }
      const prompt = this.materials.prompts[index];
      const text = action ? `Player ${index + 1}: ${action}` : "";
      if (prompt.textContent !== text) prompt.textContent = text;
      prompt.hidden = !text;
    });
  }
}
