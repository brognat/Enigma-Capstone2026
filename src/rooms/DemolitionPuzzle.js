import * as THREE from "three";

const BALL_RADIUS = 0.5;
const ANCHOR_Y = 3.05;
const RAIL_Z = -3.5;
const ROPES = [
  { name: "short", length: 1.7 },
  { name: "medium", length: 2.1 },
  { name: "long", length: 2.5 },
];
const CRANE_SPEED = 3;
const CRANE_MIN_X = -11;
const CRANE_MAX_X = 4.7;
const MATERIALS = {
  wood: { mass: 0.4 },
  steel: { mass: 6 },
  stone: { mass: 3 },
  glass: { mass: 1 },
};
const UP = new THREE.Vector3(0, 1, 0);
const SCAN_TIME = 1.2;
const FADE_TIME = 1;
const FEEDBACK_TIME = 5000;

export default class DemolitionPuzzle {
  constructor(room) {
    this.room = room;
    this.hud = document.getElementById("hud");
    this.feedback = document.getElementById("raft-feedback");
    this.feedbackTimer = null;
    this.material = "wood";
    this.state = "idle";
    this.operator = null;
    this.carried = new Map();
    this.scannerItem = null;
    this.scan = null;
    this.attachedRope = null;
    this.ropeJoint = null;
    this.ballPosition = new THREE.Vector3();
    this.anchor = new THREE.Vector3(this.room.ropeTablePosition.x, ANCHOR_Y, RAIL_Z);
    this.craneX = this.anchor.x;
    this.setMaterial("wood");
    this.room.ball.visible = false;
    this.ballPosition.set(this.anchor.x, 1.5, RAIL_Z);
    this.updateVisuals();
  }

  enablePhysics(physics) {
    this.physics = physics;
    const { RAPIER, world } = physics;
    this.anchorBody = world.createRigidBody(
      RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(this.anchor.x, this.anchor.y, this.anchor.z),
    );
    this.wallColliders = this.room.redWall.map(mesh => {
      const { width, height, depth } = mesh.geometry.parameters;
      return world.createCollider(
        RAPIER.ColliderDesc.cuboid(width / 2, height / 2, depth / 2)
          .setTranslation(mesh.position.x, mesh.position.y, mesh.position.z),
      );
    });
    this.floor = physics.world.createCollider(
      physics.RAPIER.ColliderDesc.cuboid(13, 0.05, 8)
        .setTranslation(0, -0.05, 0),
    );
    physics.world.updateSceneQueries();
    physics.addStepListener(() => this.checkWallContact());
  }

  createBall() {
    if (this.ballBody) return;
    const { RAPIER, world } = this.physics;
    this.ballBody = world.createRigidBody(
      RAPIER.RigidBodyDesc.kinematicPositionBased()
        .setTranslation(this.ballPosition.x, this.ballPosition.y, this.ballPosition.z)
        .restrictTranslations(true, true, false).lockRotations()
        .setLinearDamping(0.05).setCanSleep(false).setCcdEnabled(true),
    );
    this.ballCollider = world.createCollider(
      RAPIER.ColliderDesc.ball(BALL_RADIUS).setMass(MATERIALS[this.material].mass)
        .setRestitution(0.8).setRestitutionCombineRule(RAPIER.CoefficientCombineRule.Max)
        .setFriction(0),
      this.ballBody,
    );
    this.room.ball.visible = true;
    world.updateSceneQueries();
  }

  setMaterial(name) {
    this.material = name;
    this.room.ball.material.dispose();
    this.room.ball.material = this.room.materials.find(item => item.name === name).material.clone();
    this.room.ball.visible = true;
    if (this.ballCollider) {
      this.ballCollider.setMass(MATERIALS[name].mass);
      this.ballBody.recomputeMassPropertiesFromColliders();
      this.ballBody.wakeUp();
    }
  }

  nearControl(player) {
    return Math.hypot(player.mesh.position.x - this.room.controlPosition.x,
      player.mesh.position.z - this.room.controlPosition.z) <= 3;
  }

  nearExitDoor(player) {
    const position = player.mesh.position;
    const door = this.room.exitDoorPosition;
    return Math.hypot(position.x - door.x, position.z - door.z) <= 1.6;
  }

  nearestRope(player) {
    const position = player.mesh.position;
    return this.room.ropeChoices
      .map((rope, index) => {
        const ropePosition = rope.getWorldPosition(new THREE.Vector3());
        return {
          index,
          distance: Math.hypot(position.x - ropePosition.x, position.z - ropePosition.z),
          inFront: position.z >= ropePosition.z,
        };
      })
      .filter(option => option.inFront && option.distance <= 1.4)
      .sort((a, b) => a.distance - b.distance)[0]?.index;
  }

  attachRope(index) {
    const anchor = this.anchorBody.translation();
    const table = this.room.ropeTable;
    const { width, depth } = table.geometry.parameters;
    if (Math.abs(anchor.x - table.position.x) > width / 2 ||
        Math.abs(anchor.z - table.position.z) > depth / 2) {
      this.setFeedback("Chain cant be attached now");
      return;
    }
    if (!this.ballBody) {
      this.setFeedback(`Cannot attach ${ROPES[index].name} chain yet.`);
      return;
    }
    const { world, RAPIER } = this.physics;
    if (this.ropeJoint) world.removeImpulseJoint(this.ropeJoint, true);
    this.ropeJoint = world.createImpulseJoint(
      RAPIER.JointData.rope(ROPES[index].length, { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }),
      this.anchorBody, this.ballBody, true,
    );
    this.ballBody.setBodyType(RAPIER.RigidBodyType.Dynamic, true);
    this.attachedRope = index;
    this.setFeedback(`${ROPES[this.attachedRope].name} chain attached.`);
    this.updateVisuals();
  }

  nearestMaterial(player) {
    const position = player.mesh.position;
    const options = this.room.materials
      .filter(item => !item.heldBy && item !== this.scan?.item)
      .map(item => {
        const cubePosition = item.cube.getWorldPosition(new THREE.Vector3());
        return { item, distance: Math.hypot(position.x - cubePosition.x, position.z - cubePosition.z) };
      })
      .filter(option => option.distance <= 1.75)
      .sort((a, b) => a.distance - b.distance);
    return options[0]?.item;
  }

  nearScanner(player) {
    const position = player.mesh.position;
    return Math.hypot(position.x - this.room.scanner.position.x,
      position.z - this.room.scanner.position.z) <= 2;
  }

  returnToTable(item) {
    this.room.scene.attach(item.cube);
    item.cube.position.copy(item.home);
    item.heldBy = null;
  }

  pickUp(player, item) {
    if (item === this.scannerItem) this.scannerItem = null;
    player.mesh.attach(item.cube);
    item.cube.position.set(0, 0.2, 1.1);
    item.heldBy = player;
    this.carried.set(player, item);
  }

  placeOnScanner(player, item) {
    if (this.scan) {
      this.setFeedback("Wait for the scan to finish.");
      return;
    }
    if (this.scannerItem) this.returnToTable(this.scannerItem);
    this.room.scene.attach(item.cube);
    const scanner = this.room.scanner;
    const height = scanner.position.y + scanner.geometry.parameters.height / 2 +
      item.cube.geometry.parameters.height / 2;
    item.cube.position.set(scanner.position.x, height, scanner.position.z);
    item.heldBy = null;
    this.carried.delete(player);
    this.scannerItem = item;
    this.createBall();
    this.scan = {
      item, elapsed: 0,
      color: this.room.ball.material.color.clone(),
      opacity: this.room.ball.material.opacity,
      roughness: this.room.ball.material.roughness,
      metalness: this.room.ball.material.metalness,
      emissive: item.material.emissive.clone(),
      emissiveIntensity: item.material.emissiveIntensity,
    };
    this.setFeedback("");
  }

  updateScan(delta) {
    if (!this.scan) return;
    const scan = this.scan;
    scan.elapsed += delta;
    scan.item.material.emissive.setHex(0x27baff);
    scan.item.material.emissiveIntensity = 0.7 + 0.3 * Math.sin(scan.elapsed * 12);
    if (scan.elapsed < SCAN_TIME) return;
    const progress = Math.min((scan.elapsed - SCAN_TIME) / FADE_TIME, 1);
    const target = scan.item.material;
    const ball = this.room.ball;
    ball.visible = true;
    const transparent = scan.opacity < 1 || target.transparent;
    if (ball.material.transparent !== transparent) {
      ball.material.transparent = transparent;
      ball.material.needsUpdate = true;
    }
    ball.material.color.copy(scan.color).lerp(target.color, progress);
    ball.material.opacity = THREE.MathUtils.lerp(scan.opacity, target.opacity, progress);
    ball.material.roughness = THREE.MathUtils.lerp(scan.roughness, target.roughness, progress);
    ball.material.metalness = THREE.MathUtils.lerp(scan.metalness, target.metalness, progress);
    if (progress === 1) {
      target.emissive.copy(scan.emissive);
      target.emissiveIntensity = scan.emissiveIntensity;
      this.setMaterial(scan.item.name);
      this.scan = null;
    }
  }

  setFeedback(text) {
    if (!this.feedback) return;
    clearTimeout(this.feedbackTimer);
    this.feedbackTimer = null;
    this.feedback.textContent = text;
    this.feedback.hidden = !text;
    if (text) {
      this.feedbackTimer = setTimeout(() => {
        this.feedback.textContent = "";
        this.feedback.hidden = true;
        this.feedbackTimer = null;
      }, FEEDBACK_TIME);
    }
  }

  interact(player) {
    if (this.operator === player) {
      this.operator = null;
      this.updateHud();
      return;
    }
    if (this.state === "complete") return;
    const held = this.carried.get(player);
    if (held) {
      if (this.nearScanner(player)) this.placeOnScanner(player, held);
      else {
        this.returnToTable(held);
        this.carried.delete(player);
      }
      this.updateHud();
      return;
    }
    const rope = this.nearestRope(player);
    if (rope !== undefined) {
      this.attachRope(rope);
      this.updateHud();
      return;
    }
    const material = this.nearestMaterial(player);
    if (material) {
      this.pickUp(player, material);
      this.updateHud();
      return;
    }
    if (!this.nearControl(player)) return;
    if (this.operator) {
      this.setFeedback("The crane is already in use.");
    } else if ([this.room.player1, this.room.player2].some(({ mesh }) =>
      Math.abs(mesh.position.z - RAIL_Z) < 1.2 &&
      mesh.position.x >= CRANE_MIN_X - 1 && mesh.position.x <= CRANE_MAX_X + 2)) {
      this.setFeedback("Both players must stand clear of the swing area.");
    } else {
      this.operator = player;
      this.setFeedback("");
    }
    this.updateHud();
  }

  moveCrane(delta, direction) {
    if (!this.anchorBody) return;
    if (this.operator && this.state !== "complete") {
      this.craneX = THREE.MathUtils.clamp(
        this.craneX + direction * CRANE_SPEED * delta, CRANE_MIN_X, CRANE_MAX_X,
      );
    }
    this.anchorBody.setNextKinematicTranslation({ x: this.craneX, y: ANCHOR_Y, z: RAIL_Z });
  }

  update(delta) {
    this.updateScan(delta);
    if (this.anchorBody) this.anchor.copy(this.anchorBody.translation());
    if (this.ballBody) {
      this.ballPosition.copy(this.ballBody.translation());
    }
    if (this.anchorBody) this.updateVisuals();
    const players = [this.room.player1, this.room.player2];
    if (this.state === "wall-broken" && players.some(player => this.nearExitDoor(player))) {
      this.room.exitDoor.rotation.y = -Math.PI / 2;
      this.physics.world.removeCollider(this.room.exitBarrier, true);
      this.room.exitBarrier = null;
      this.physics.world.updateSceneQueries();
      this.state = "exit-open";
      this.setFeedback("The exit is open.");
    }
    if (this.state === "exit-open" && players.some(({ mesh }) =>
      Math.abs(mesh.position.x - this.room.exitDoorPosition.x) < 0.8 &&
      mesh.position.z <= this.room.exitDoorPosition.z)) {
      this.state = "complete";
      this.room.onPuzzleComplete?.();
      return;
    }
    this.updateHud();
  }

  checkWallContact() {
    if (this.state !== "idle" || this.material !== "steel" ||
        ROPES[this.attachedRope]?.name !== "medium" || !this.wallColliders) return;
    for (const collider of this.wallColliders) {
      let touching = false;
      this.physics.world.contactPair(this.ballCollider, collider, manifold => {
        if (manifold.numSolverContacts() > 0) touching = true;
      });
      if (touching) {
        this.state = "wall-broken";
        for (const wall of this.room.redWall) this.room.scene.remove(wall);
        for (const wallCollider of this.wallColliders) {
          this.physics.world.removeCollider(wallCollider, true);
        }
        this.wallColliders = [];
        this.physics.world.updateSceneQueries();
        this.setFeedback("The ruby wall broke. Open the exit door.");
        return;
      }
    }
  }

  updateVisuals() {
    this.room.crane.position.x = this.anchor.x;
    this.room.boom.position.set(this.anchor.x, ANCHOR_Y, (RAIL_Z + this.anchor.z) / 2);
    this.room.boom.scale.z = Math.max(0.01, Math.abs(this.anchor.z - RAIL_Z));
    this.room.ball.position.copy(this.ballPosition);
    const cable = this.ballPosition.clone().sub(this.anchor);
    const cableLength = Math.max(0, cable.length() - BALL_RADIUS);
    this.room.cable.visible = this.attachedRope !== null && cableLength > 0;
    if (cableLength > 0) {
      cable.normalize();
      this.room.cable.position.copy(this.anchor).addScaledVector(cable, cableLength / 2);
      this.room.cable.quaternion.setFromUnitVectors(UP, cable);
      const links = this.room.cable.children;
      const count = Math.min(links.length, Math.ceil(cableLength / 0.14));
      links.forEach((link, index) => {
        link.visible = index < count;
        if (link.visible) link.position.y = -cableLength / 2 + (index + 0.5) * cableLength / count;
      });
    }
  }

  updateHud() {
    if (!this.hud || !this.room.player1 || !this.room.player2) return;
    if (this.state === "complete") {
      const release = this.operator
        ? `Press ${this.operator === this.room.player1 ? "E" : "M"} to exit crane.\n` : "";
      this.hud.textContent = `${release}Red: W A S D | Blue: Arrow keys`;
      return;
    }
    const prompts = [this.room.player1, this.room.player2].map((player, index) => {
      const key = index === 0 ? "E" : "M";
      if (this.operator === player) {
        const movement = index === 0 ? "A: left | D: right" : "Left/Right: move crane";
        return `Press ${key} to exit crane. ${movement}`;
      }
      if (this.state === "exit-open" && this.nearExitDoor(player)) {
        return "Walk through the open door.";
      }
      const held = this.carried.get(player);
      if (held) return this.nearScanner(player)
        ? `Player ${index + 1}: ${key} places ${held.name} on scanner`
        : `Player ${index + 1}: carry ${held.name} to scanner | ${key} returns it`;
      const rope = this.nearestRope(player);
      if (rope !== undefined) return `Player ${index + 1}: ${key}: Attach ${ROPES[rope].name} chain`;
      const material = this.nearestMaterial(player);
      if (material) return `Player ${index + 1}: ${key} picks up ${material.name}`;
      if (this.nearControl(player)) return `Press ${key} to operate crane.`;
      return "";
    }).filter(Boolean);
    const text = [...prompts, "Red: W A S D | Blue: Arrow keys"].join("\n");
    if (this.hud.textContent !== text) this.hud.textContent = text;
  }
}
