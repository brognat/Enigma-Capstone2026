import * as THREE from "three";
import Player, { createVictor } from "../game/core/Player.js";
import PlayerController from "../game/core/PlayerController.js";
import BaseRoom from "./BaseRoom.js";
import { addOutdoorBackWall, OUTDOOR_DOOR_WIDTH, OUTDOOR_DOOR_HEIGHT } from "./OutdoorBackWall.js";
import { addOutdoorForest } from "./OutdoorForest.js";
import { addMazeStyleDoor } from "./Door.js";
import { assetLoader } from "../game/core/AssetLoader.js";
import { logger } from "../website/Logger.js";

const ROOM_W = 26;
const ROOM_D = 16;
const WALL_H = 5;
const BACK_Z = -ROOM_D / 2;
const TILE_W = 2.5;
const INITIAL_TEMP_F = 32;
const SAFE_MIN_TEMP_F = 30;
const SAFE_MAX_TEMP_F = 36;
const SIM_DURATION_SEC = 6.0;
const SIM_TOTAL_MINUTES = 60;
const SIMULATOR_COOP_WINDOW_SEC = 2.0;
const DOOR_COOP_WINDOW_SEC = 2.0;
const DOOR_OPEN_DURATION_SEC = 5.0;
const DOOR_SWING_ANGLE = Math.PI * 0.48;
const DOOR_SWING_SPEED = 4.5;
const SHELTER_X = 0;
const SHELTER_Z = -1;
const SHELTER_W = 3.6;
const SHELTER_D = 2.4;
const SHELTER_H = 2.3;
const VENT_GAP_BOTTOM = 1.05;
const VENT_GAP_TOP = 1.95;
const PILE_Z = 3.4;
const PILE_SPACING = 4.2;
const DISPLAY_X = -7.2;
const EXIT_GUIDE_DEPTH = 4;

const WALL_MATERIALS = new Set(["aluminum", "plastic", "cloth", "cardboard"]);
const INSULATING_MATERIALS = new Set(["cloth", "cardboard"]);
const PROTECTIVE_ROOF_MATERIALS = new Set(["aluminum", "cloth", "cardboard"]);

const v = (x, y, z) => new THREE.Vector3(x, y, z);
const mat = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.9, ...extra });

const floorMat = mat(0xb9ac91, { roughness: 0.95 });
const timber = mat(0x785034, { roughness: 0.95 });
const soil = mat(0x3e291b, { roughness: 1 });
const leafMat = mat(0x477b32);
const terracotta = mat(0xad5d3c, { roughness: 0.95, side: THREE.DoubleSide });
const glassFrame = mat(0x738a7b, { metalness: 0.65, roughness: 0.45 });
const woodFrame = mat(0x806546);
const tarp = mat(0x25282b);
const cloth = mat(0xc4ab7b, { roughness: 1 });
const cardboard = mat(0xa67b50, { roughness: 0.95 });
const bars = mat(0x4b535e, { metalness: 0.85, roughness: 0.3 });
const weave = mat(0x8e7953, { roughness: 1 });
const seam = mat(0x7d5834, { roughness: 0.95 });

class ClimateChamber extends BaseRoom {
  // Initializes room state, shelter layer slots, simulator state, room timer, and builds the 3D scene
  constructor(canvasWidth, canvasHeight, timeLimitMinutes = -1) {
    super(canvasWidth, canvasHeight);
    this.roomTimeLimitMinutes = timeLimitMinutes;
    this.roomTimeLimitSec = timeLimitMinutes > 0 ? timeLimitMinutes * 60 : null;
    this.roomStartTime = null;
    this.roomTimedOut = false;
    this.elapsedTime = 0;
    this.victorTemperature = INITIAL_TEMP_F;
    this.ambientTemperature = INITIAL_TEMP_F;
    this.puzzleSolved = false;
    this.shelterWallColliders = null;
    this.shelterState = {
      outerWall: null,
      innerWall: null,
      roof: null,
      vents: false,
    };
    this.heldMaterials = {
      player1: null,
      player2: null,
    };
    this.carriedMeshes = {
      player1: null,
      player2: null,
    };
    this.simulatorState = {
      running: false,
      status: "idle",
      statusMessage: "",
      simMinutes: 0,
      profile: null,
      interactions: {
        player1: null,
        player2: null,
      },
    };
    this.exitDoor = null;
    this.build();
  }

  // Updates the room time limit (in minutes, or -1 for unlimited)
  setTimeLimit(minutes) {
    this.roomTimeLimitMinutes = minutes;
    this.roomTimeLimitSec = minutes > 0 ? minutes * 60 : null;
  }

  // Constructs the greenhouse environment, Victor, spaced material piles, shelter layers, sensor zones, and exit
  build() {
    this.camera.fov = 55;
    this.camera.far = 200;
    this.camera.position.set(0, 13, ROOM_D / 2 + 9);
    this.camera.lookAt(0, 0, -3);
    this.camera.updateProjectionMatrix();

    this.scene.background = new THREE.Color(0xd9e9df);
    this.scene.add(new THREE.HemisphereLight(0xfff5dc, 0x685039, 0.75));
    const sun = new THREE.DirectionalLight(0xffdf9a, 4.5);
    sun.position.set(-10, 18, 8);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, {
      left: -22, right: 22, top: 22, bottom: -22, near: 0.5, far: 70,
    });
    sun.shadow.normalBias = 0.025;
    sun.shadow.bias = -0.0001;
    this.scene.add(sun);

    this.#buildFloor();
    this.#buildGlassWalls();
    addOutdoorForest(this.scene, ROOM_W, [-6, -3, 0, 3, 6]);
    this.#buildPlanters();
    this.#buildVictor();
    this.#buildMaterialPiles();
    this.#buildShelter();
    this.#buildTemperatureDisplay();
    this.#buildSimulatorZone();
    this.#setUpExitDoorway();
    this.setUpPlayers();
    this.#loadTextures();
  }

  // Builds the interior greenhouse floor and surrounding outdoor grass border
  #buildFloor() {
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(ROOM_W, ROOM_D), floorMat);
    floor.name = "greenhouse-floor";
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    floor.userData.physics = { mass: 0, restitution: 0 };
    this.scene.add(floor);

    const border = 8;
    const outerWidth = ROOM_W + border * 2;
    this.grassSurfaces = [];
    for (const [width, depth, x, z] of [
      [border, ROOM_D, -(ROOM_W + border) / 2, 0],
      [border, ROOM_D, (ROOM_W + border) / 2, 0],
      [outerWidth, border, 0, BACK_Z - border / 2],
      [outerWidth, border, 0, ROOM_D / 2 + border / 2],
    ]) {
      const grassMaterial = mat(0x68845b, { roughness: 0.95 });
      const grass = new THREE.Mesh(new THREE.PlaneGeometry(width, depth), grassMaterial);
      grass.name = "outside-grass";
      grass.rotation.x = -Math.PI / 2;
      grass.position.set(x, -0.02, z);
      grass.receiveShadow = true;
      this.scene.add(grass);
      this.grassSurfaces.push({ material: grassMaterial, width, depth });
    }
  }

  // Builds decorative raised timber planters along the side walls and terracotta pots near the back wall
  #buildPlanters() {
    const leafGeometry = new THREE.SphereGeometry(1, 10, 8);
    const addPlant = (group, x, y, z) => {
      for (const side of [-1, 1]) {
        const leaf = new THREE.Mesh(leafGeometry, leafMat);
        leaf.scale.set(0.12, 0.36, 0.1);
        leaf.position.set(x + side * 0.12, y + 0.24, z);
        leaf.rotation.z = side * -0.5;
        leaf.castShadow = true;
        group.add(leaf);
      }
    };

    for (const x of [-11.6, 11.6]) {
      for (const z of [-4.6, 0, 4.6]) {
        const bed = new THREE.Group();
        bed.name = "soil-planter";
        bed.position.set(x, 0, z);
        const addBox = (width, height, depth, px, py, pz, material) => {
          const mesh = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), material);
          mesh.position.set(px, py, pz);
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          bed.add(mesh);
        };
        addBox(1.55, 0.3, 3.2, 0, 0.15, 0, soil);
        for (const side of [-1, 1]) {
          addBox(0.12, 0.45, 3.4, side * 0.83, 0.225, 0, timber);
          addBox(1.78, 0.45, 0.12, 0, 0.225, side * 1.64, timber);
        }
        for (const plantZ of [-1, 0, 1]) {
          addPlant(bed, -0.3, 0.3, plantZ);
          addPlant(bed, 0.3, 0.3, plantZ + 0.2);
        }
        this.scene.add(bed);
        this.addStaticBoxCollider(1.8, 1.0, 3.4, v(x, 0.5, z), 0, "soil-planter-collider");
      }
    }

    for (const x of [-9, -4.5, 4.5, 9]) {
      const pot = new THREE.Group();
      pot.name = "terracotta-planter";
      pot.position.set(x, 0, -6.7);
      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.38, 0.7, 20, 1, true), terracotta);
      body.position.y = 0.35;
      body.castShadow = true;
      body.receiveShadow = true;
      pot.add(body);
      const dirt = new THREE.Mesh(new THREE.CircleGeometry(0.51, 20), soil);
      dirt.rotation.x = -Math.PI / 2;
      dirt.position.y = 0.61;
      dirt.receiveShadow = true;
      pot.add(dirt);
      addPlant(pot, 0, 0.61, 0);
      this.scene.add(pot);
      this.addStaticBoxCollider(1.1, 1.2, 1.1, v(x, 0.6, -6.7), 0, "terracotta-pot-collider");
    }
  }

  // Builds the frosted side glass walls and perimeter room boundary colliders
  #buildGlassWalls() {
    const textureSize = 128;
    const pixels = new Uint8Array(textureSize * textureSize * 4);
    for (let y = 0; y < textureSize; y++) {
      for (let x = 0; x < textureSize; x++) {
        const noise = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
        const shade = 110 + Math.floor((noise - Math.floor(noise)) * 100);
        pixels.set([shade, shade, shade, 255], (y * textureSize + x) * 4);
      }
    }
    const frost = new THREE.DataTexture(pixels, textureSize, textureSize);
    frost.wrapS = frost.wrapT = THREE.RepeatWrapping;
    frost.repeat.set(3, 3);
    frost.needsUpdate = true;

    const glass = new THREE.MeshPhysicalMaterial({
      color: 0xc6e3cb,
      transmission: 0.85,
      thickness: 0.12,
      ior: 1.45,
      attenuationColor: 0x8dbd97,
      attenuationDistance: 4,
      roughness: 0.32,
      bumpMap: frost,
      bumpScale: 0.014,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const panelWidth = ROOM_D / 6;
    const panelHeight = WALL_H / 2;
    const panelGeometry = new THREE.PlaneGeometry(panelWidth - 0.07, panelHeight - 0.07);

    for (const x of [-ROOM_W / 2, ROOM_W / 2]) {
      const wall = new THREE.Group();
      wall.position.x = x;
      wall.rotation.y = x < 0 ? Math.PI / 2 : -Math.PI / 2;
      for (let column = 0; column < 6; column++) {
        for (let row = 0; row < 2; row++) {
          const pane = new THREE.Mesh(panelGeometry, glass);
          pane.name = "greenhouse-glass-panel";
          pane.userData.playerWall = true;
          pane.position.set(-ROOM_D / 2 + (column + 0.5) * panelWidth, (row + 0.5) * panelHeight, 0);
          wall.add(pane);
        }
      }
      const addFrame = (width, height, px, py) => {
        const rail = new THREE.Mesh(new THREE.BoxGeometry(width, height, 0.08), glassFrame);
        rail.name = "greenhouse-panel-frame";
        rail.position.set(px, py, 0);
        rail.castShadow = true;
        rail.receiveShadow = true;
        wall.add(rail);
      };
      for (let column = 0; column <= 6; column++) {
        addFrame(0.07, WALL_H, -ROOM_D / 2 + column * panelWidth, WALL_H / 2);
      }
      for (const y of [0.035, panelHeight, WALL_H - 0.035]) {
        addFrame(ROOM_D, 0.07, 0, y);
      }
      this.scene.add(wall);
    }

    this.addStaticBoxCollider(0.2, WALL_H, ROOM_D, v(-ROOM_W / 2, WALL_H / 2, 0), 0, "left-glass-wall-collider");
    this.addStaticBoxCollider(0.2, WALL_H, ROOM_D, v(ROOM_W / 2, WALL_H / 2, 0), 0, "right-glass-wall-collider");
    const sideWidth = (ROOM_W - OUTDOOR_DOOR_WIDTH) / 2;
    for (const side of [-1, 1]) {
      this.addStaticBoxCollider(
        sideWidth,
        WALL_H,
        0.3,
        v((side * (OUTDOOR_DOOR_WIDTH + sideWidth)) / 2, WALL_H / 2, BACK_Z),
        0,
        "back-wall-collider",
      );
    }
    this.addStaticBoxCollider(
      OUTDOOR_DOOR_WIDTH,
      WALL_H - OUTDOOR_DOOR_HEIGHT,
      0.3,
      v(0, (WALL_H + OUTDOOR_DOOR_HEIGHT) / 2, BACK_Z),
      0,
      "back-wall-top-collider",
    );
    this.addStaticBoxCollider(ROOM_W, WALL_H, 0.3, v(0, WALL_H / 2, ROOM_D / 2), 0, "front-wall-collider");
  }

  // Spawns Victor at the center of the shelter frame with a thermal status head light
  #buildVictor() {
    const victor = createVictor();
    victor.name = "Victor";
    victor.position.set(SHELTER_X, 0, SHELTER_Z);
    const head = victor.getObjectByName("victor-head");
    this.victorHead = head;
    this.victorSkinColor = head.material.color.clone();
    this.victorHeadLight = new THREE.PointLight(0x287dff, 0, 1.8, 2);
    this.victorHeadLight.name = "victor-temperature-light";
    this.victorHeadLight.position.set(0, 0.15, 0.35);
    head.add(this.victorHeadLight);
    this.#updateVictorHeadLight(this.victorTemperature, false);

    this.scene.add(victor);
    this.addStaticBoxCollider(0.8, 1.8, 0.5, v(SHELTER_X, 0.9, SHELTER_Z), 0, "victor-collider");
  }

  // Tints Victor's head light and skin emissive color for cold (<30°F), safe (30-36°F), or hot (>36°F) states
  #updateVictorHeadLight(temperature, shelterCorrect) {
    const cold = THREE.MathUtils.clamp((SAFE_MIN_TEMP_F - temperature) / 3, 0, 1);
    const hot = THREE.MathUtils.clamp((temperature - SAFE_MAX_TEMP_F) / 6, 0, 1);
    const strength = shelterCorrect ? 1 : Math.max(cold, hot);
    this.victorHeadLight.color.set(shelterCorrect ? 0x32d85a : cold > 0 ? 0x287dff : 0xff3018);
    this.victorHeadLight.intensity = strength * 1.2;
    this.victorHeadLight.visible = strength > 0;
    const material = this.victorHead.material;
    material.color.copy(this.victorSkinColor).lerp(this.victorHeadLight.color, strength * (cold > 0 && !shelterCorrect ? 0.85 : 0.65));
    material.emissive.copy(this.victorHeadLight.color);
    material.emissiveIntensity = strength * 0.35;
  }

  // Creates an invisible box mesh without userData.physics so registerInteractable owns its Rapier collider
  #createHitbox(width, height, depth, pos, name = "") {
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(width, height, depth),
      new THREE.MeshBasicMaterial({ visible: false }),
    );
    mesh.position.copy(pos);
    if (name) mesh.name = name;
    this.scene.add(mesh);
    return mesh;
  }

  // Builds a small timber-mounted nameplate behind each material pile facing the camera
  #createMaterialSign(label, x) {
    const canvas = document.createElement("canvas");
    canvas.width = 512;
    canvas.height = 144;
    const context = canvas.getContext("2d");
    if (!context) {
      throw new Error("Unable to create a material sign texture.");
    }

    context.fillStyle = "#182321";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.strokeStyle = "#c4ab7b";
    context.lineWidth = 10;
    context.strokeRect(8, 8, canvas.width - 16, canvas.height - 16);

    context.font = "bold 52px sans-serif";
    context.fillStyle = "#f4f1ea";
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.fillText(label, canvas.width / 2, canvas.height / 2 + 2);

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;

    const signGroup = new THREE.Group();
    signGroup.name = `${label.toLowerCase().replace(/\s+/g, "-")}-sign`;
    signGroup.position.set(x, 0, PILE_Z - 0.56);

    const post = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.08, 0.08), timber);
    post.position.y = 0.54;
    post.castShadow = true;
    signGroup.add(post);

    const board = new THREE.Group();
    board.position.set(0, 1.12, 0.03);
    board.rotation.x = -0.45;

    const backing = new THREE.Mesh(new THREE.BoxGeometry(1.78, 0.5, 0.05), timber);
    backing.castShadow = true;
    board.add(backing);

    const face = new THREE.Mesh(
      new THREE.PlaneGeometry(1.7, 0.44),
      new THREE.MeshBasicMaterial({ map: texture, toneMapped: false }),
    );
    face.position.z = 0.028;
    board.add(face);

    signGroup.add(board);
    this.scene.add(signGroup);
    return signGroup;
  }

  // Builds five spaced material piles with labels, solid bases, and non-overlapping walkable interaction sensors
  #buildMaterialPiles() {
    const reflectionCanvas = document.createElement("canvas");
    reflectionCanvas.width = 128;
    reflectionCanvas.height = 64;
    const context = reflectionCanvas.getContext("2d");
    if (!context) {
      throw new Error("Unable to create the aluminum reflection texture.");
    }
    const gradient = context.createLinearGradient(0, 0, 0, 64);
    gradient.addColorStop(0, "#c5e0f2");
    gradient.addColorStop(0.4, "#ffffff");
    gradient.addColorStop(0.5, "#dce5e8");
    gradient.addColorStop(0.55, "#68776b");
    gradient.addColorStop(1, "#b9ac91");
    context.fillStyle = gradient;
    context.fillRect(0, 0, 128, 64);
    const reflection = new THREE.CanvasTexture(reflectionCanvas);
    reflection.mapping = THREE.EquirectangularReflectionMapping;
    reflection.colorSpace = THREE.SRGBColorSpace;

    const aluminum = mat(0xe3e9ee, {
      metalness: 0.95,
      roughness: 0.12,
      envMap: reflection,
      envMapIntensity: 1.1,
    });

    this.baseMaterials = { aluminum, plastic: tarp, cloth, cardboard, bars };
    this.shelterMaterials = Object.fromEntries(
      Object.entries(this.baseMaterials).map(([name, material]) => {
        const cover = material.clone();
        cover.transparent = true;
        cover.opacity = name === "bars" ? 0.95 : 0.78;
        cover.depthWrite = false;
        cover.side = THREE.DoubleSide;
        return [name, cover];
      }),
    );

    const addBox = (group, width, height, depth, material, x, y, z) => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), material);
      mesh.position.set(x, y, z);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      group.add(mesh);
      return mesh;
    };

    const materialOrder = ["aluminum", "plastic", "cloth", "cardboard", "bars"];
    const pileX = (index) => (index - (materialOrder.length - 1) / 2) * PILE_SPACING;
    const createPile = (name, x) => {
      const pile = new THREE.Group();
      pile.name = name;
      pile.position.set(x, 0, PILE_Z);
      this.scene.add(pile);
      return pile;
    };

    // Pile 0: Reflective corrugated aluminum panels
    const aluminumX = pileX(0);
    const panels = createPile("reflective-aluminum-panel-pile", aluminumX);
    for (let layer = 0; layer < 4; layer++) {
      const sheet = new THREE.Group();
      sheet.position.set((layer % 2) * 0.1, 0.05 + layer * 0.12, 0);
      sheet.rotation.y = (layer % 2 === 0 ? -1 : 1) * 0.06;
      panels.add(sheet);
      addBox(sheet, 1.7, 0.04, 1.2, aluminum, 0, 0, 0);
      for (let ridge = 0; ridge < 7; ridge++) {
        addBox(sheet, 0.05, 0.05, 1.2, aluminum, (ridge - 3) * 0.24, 0.04, 0);
      }
    }
    this.aluminumPanel = panels.children[0];

    // Pile 1: Rolled black plastic tarps
    const tarpX = pileX(1);
    const tarps = createPile("black-tarp-roll-pile", tarpX);
    const rollGeometry = new THREE.CylinderGeometry(0.2, 0.2, 1.6, 16);
    const bandGeometry = new THREE.CylinderGeometry(0.21, 0.21, 0.08, 16);
    for (const [y, z] of [[0.2, -0.42], [0.2, 0], [0.2, 0.42], [0.55, -0.21], [0.55, 0.21]]) {
      const roll = new THREE.Mesh(rollGeometry, tarp);
      roll.rotation.z = Math.PI / 2;
      roll.position.set(0, y, z);
      roll.castShadow = true;
      roll.receiveShadow = true;
      for (const offset of [-0.5, 0.5]) {
        const band = new THREE.Mesh(bandGeometry, cloth);
        band.position.y = offset;
        band.castShadow = true;
        roll.add(band);
      }
      tarps.add(roll);
    }

    // Pile 2: Folded woven shade cloth sheets
    const clothX = pileX(2);
    const shadeCloth = createPile("woven-shade-cloth-pile", clothX);
    for (let layer = 0; layer < 3; layer++) {
      const x = (layer % 2) * 0.1;
      const y = 0.07 + layer * 0.14;
      addBox(shadeCloth, 1.6, 0.14, 1.15, cloth, x, y, 0);
      for (let thread = 0; thread < 8; thread++) {
        addBox(shadeCloth, 0.018, 0.008, 1.1, weave, x - 0.7 + thread * 0.2, y + 0.074, 0);
      }
      for (let thread = 0; thread < 6; thread++) {
        addBox(shadeCloth, 1.54, 0.008, 0.018, weave, x, y + 0.078, -0.48 + thread * 0.19);
      }
    }

    // Pile 3: Stacked corrugated cardboard sheets
    const cardboardX = pileX(3);
    const cardboardPile = createPile("cardboard-sheet-pile", cardboardX);
    for (let layer = 0; layer < 4; layer++) {
      const x = (layer % 2) * 0.08;
      const y = 0.06 + layer * 0.12;
      addBox(cardboardPile, 1.65, 0.1, 1.15, cardboard, x, y, 0);
      addBox(cardboardPile, 1.65, 0.015, 0.04, seam, x, y + 0.052, 0);
    }

    // Pile 4: Bundled steel vent bars
    const barsX = pileX(4);
    const barsPile = createPile("metal-bars-pile", barsX);
    const barGeometry = new THREE.CylinderGeometry(0.055, 0.055, 1.65, 12);
    for (let row = 0; row < 2; row++) {
      const count = row === 0 ? 5 : 4;
      for (let i = 0; i < count; i++) {
        const bar = new THREE.Mesh(barGeometry, bars);
        bar.rotation.z = Math.PI / 2;
        const zOffset = (i - (count - 1) / 2) * 0.22;
        bar.position.set(0, 0.1 + row * 0.14, zOffset);
        bar.castShadow = true;
        bar.receiveShadow = true;
        barsPile.add(bar);
      }
    }

    const pileEntries = [
      { material: "aluminum", label: "ALUMINUM", object: panels, x: aluminumX, colliderW: 1.85, colliderH: 0.6 },
      { material: "plastic", label: "TARP", object: tarps, x: tarpX, colliderW: 1.75, colliderH: 0.8 },
      { material: "cloth", label: "CLOTH", object: shadeCloth, x: clothX, colliderW: 1.75, colliderH: 0.5 },
      { material: "cardboard", label: "CARDBOARD", object: cardboardPile, x: cardboardX, colliderW: 1.75, colliderH: 0.55 },
      { material: "bars", label: "METAL BARS", object: barsPile, x: barsX, colliderW: 1.75, colliderH: 0.35 },
    ];

    // Attach signs, tight solid colliders, and wide-spaced walkable sensor zones so adjacent piles never overlap
    this.materialPiles = pileEntries.map((entry) => {
      const sign = this.#createMaterialSign(entry.label, entry.x);
      this.addStaticBoxCollider(
        entry.colliderW,
        entry.colliderH,
        1.25,
        v(entry.x, entry.colliderH / 2, PILE_Z),
        0,
        `${entry.material}-pile-collider`,
      );
      const sensor = this.#createHitbox(
        2.2,
        1.6,
        1.85,
        v(entry.x, 0.8, PILE_Z),
        `material-${entry.material}-sensor`,
      );
      this.registerInteractable(sensor, `material-${entry.material}`, true);
      return { ...entry, sign, sensor };
    });
  }

  // Builds a wall layer with both solid full-height panels and split vent-gap panels
  #createWallLayer(name, offset, topHeight, frontHeight, material) {
    const group = new THREE.Group();
    group.name = name;
    const solidPanels = [];
    const ventedPanels = [];

    const addPanel = (targetList, w, h, d, x, y, z) => {
      const panel = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
      panel.position.set(x, y, z);
      panel.castShadow = true;
      panel.receiveShadow = true;
      group.add(panel);
      targetList.push(panel);
    };

    const halfW = SHELTER_W / 2;
    const halfD = SHELTER_D / 2;
    const sideW = SHELTER_W - (offset < 0 ? 0.18 : 0);
    const sideD = SHELTER_D - (offset < 0 ? 0.18 : 0);
    const thickness = offset < 0 ? 0.07 : 0.06;

    // Front cutaway sill (always present so Victor remains visible)
    const frontSill = new THREE.Mesh(
      new THREE.BoxGeometry(sideW, frontHeight, thickness),
      material,
    );
    frontSill.position.set(0, frontHeight / 2, halfD + offset);
    frontSill.castShadow = true;
    frontSill.receiveShadow = true;
    group.add(frontSill);

    // Solid full-height panels (used when vents are not installed)
    addPanel(solidPanels, thickness, topHeight, sideD, -halfW - offset, topHeight / 2, 0);
    addPanel(solidPanels, thickness, topHeight, sideD, halfW + offset, topHeight / 2, 0);
    addPanel(solidPanels, sideW, topHeight, thickness, 0, topHeight / 2, -halfD - offset);

    // Split panels with a clean vent gap from VENT_GAP_BOTTOM to VENT_GAP_TOP (used when vents are installed)
    const lowerH = VENT_GAP_BOTTOM;
    const upperH = Math.max(0.08, topHeight - VENT_GAP_TOP);
    const upperY = VENT_GAP_TOP + upperH / 2;

    for (const sideX of [-halfW - offset, halfW + offset]) {
      addPanel(ventedPanels, thickness, lowerH, sideD, sideX, lowerH / 2, 0);
      addPanel(ventedPanels, thickness, upperH, sideD, sideX, upperY, 0);
    }
    addPanel(ventedPanels, sideW, lowerH, thickness, 0, lowerH / 2, -halfD - offset);
    addPanel(ventedPanels, sideW, upperH, thickness, 0, upperY, -halfD - offset);

    this.shelter.add(group);
    return { group, solidPanels, ventedPanels };
  }

  // Builds the wooden shelter frame, layer meshes (outer wall, inner wall, roof, barred vents), and two interaction zones
  #buildShelter() {
    this.shelter = new THREE.Group();
    this.shelter.name = "victor-shelter";
    this.shelter.position.set(SHELTER_X, 0, SHELTER_Z);
    this.shelter.userData.noPlayerCollision = true;

    const halfW = SHELTER_W / 2;
    const halfD = SHELTER_D / 2;
    for (const x of [-halfW, halfW]) {
      for (const z of [-halfD, halfD]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.1, SHELTER_H, 0.1), woodFrame);
        post.position.set(x, SHELTER_H / 2, z);
        post.castShadow = true;
        this.shelter.add(post);
      }
    }

    const defaultCover = this.shelterMaterials.cloth;

    // Outer and inner wall layers support both solid full-height mode and split vent-gap mode
    this.outerWallLayer = this.#createWallLayer("shelter-outer-wall", 0.04, SHELTER_H - 0.1, 0.55, defaultCover);
    this.innerWallLayer = this.#createWallLayer("shelter-inner-wall", -0.08, SHELTER_H - 0.25, 0.45, defaultCover);

    // Overhead roof panel resting across the top of the four corner posts
    this.roofMesh = new THREE.Mesh(
      new THREE.BoxGeometry(SHELTER_W + 0.24, 0.08, SHELTER_D + 0.24),
      defaultCover,
    );
    this.roofMesh.name = "shelter-roof";
    this.roofMesh.position.set(0, SHELTER_H + 0.04, 0);
    this.roofMesh.castShadow = true;
    this.roofMesh.receiveShadow = true;
    this.shelter.add(this.roofMesh);

    // Metal bar vents spanning the open vent gap (VENT_GAP_BOTTOM to VENT_GAP_TOP) along left, right, and back
    this.ventBarsGroup = new THREE.Group();
    this.ventBarsGroup.name = "shelter-vent-bars";
    const gapHeight = VENT_GAP_TOP - VENT_GAP_BOTTOM;
    const gapCenterY = (VENT_GAP_BOTTOM + VENT_GAP_TOP) / 2;
    const ventBarGeo = new THREE.CylinderGeometry(0.025, 0.025, gapHeight + 0.04, 10);

    for (const sideX of [-halfW, halfW]) {
      for (const railY of [VENT_GAP_BOTTOM, VENT_GAP_TOP]) {
        const rail = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.035, SHELTER_D - 0.12), bars);
        rail.position.set(sideX, railY, 0);
        rail.castShadow = true;
        this.ventBarsGroup.add(rail);
      }
      for (let i = 0; i < 8; i++) {
        const bar = new THREE.Mesh(ventBarGeo, bars);
        bar.position.set(sideX, gapCenterY, -halfD + 0.2 + i * ((SHELTER_D - 0.4) / 7));
        bar.castShadow = true;
        this.ventBarsGroup.add(bar);
      }
    }

    for (const railY of [VENT_GAP_BOTTOM, VENT_GAP_TOP]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(SHELTER_W - 0.12, 0.035, 0.14), bars);
      rail.position.set(0, railY, -halfD);
      rail.castShadow = true;
      this.ventBarsGroup.add(rail);
    }
    for (let i = 0; i < 11; i++) {
      const bar = new THREE.Mesh(ventBarGeo, bars);
      bar.position.set(-halfW + 0.25 + i * ((SHELTER_W - 0.5) / 10), gapCenterY, -halfD);
      bar.castShadow = true;
      this.ventBarsGroup.add(bar);
    }
    this.shelter.add(this.ventBarsGroup);

    this.shelterGeometry = new THREE.BoxGeometry(1, 1, 1);
    this.carriedGeometry = new THREE.BoxGeometry(0.75, 0.08, 0.55);
    this.#buildPlacementPreviews();
    this.scene.add(this.shelter);

    // Front interaction zone (Player 1 -> Roof, Player 2 -> Inner Wall)
    const frontSensor = this.#createHitbox(
      2.4,
      1.6,
      0.7,
      v(SHELTER_X, 0.8, SHELTER_Z + halfD + 0.45),
      "shelter-front-sensor",
    );
    this.registerInteractable(frontSensor, "shelter-front", true);

    // Side & back U-shaped interaction zone (Player 1 -> Outer Wall, Player 2 -> Metal Bar Vents)
    const sideSensors = [
      [0.7, 1.6, 2.2, v(SHELTER_X - halfW - 0.45, 0.8, SHELTER_Z - 0.2), "shelter-left-sensor"],
      [0.7, 1.6, 2.2, v(SHELTER_X + halfW + 0.45, 0.8, SHELTER_Z - 0.2), "shelter-right-sensor"],
      [3.6, 1.6, 0.7, v(SHELTER_X, 0.8, SHELTER_Z - halfD - 0.45), "shelter-back-sensor"],
    ];
    for (const [w, h, d, pos, name] of sideSensors) {
      const sensor = this.#createHitbox(w, h, d, pos, name);
      this.registerInteractable(sensor, "shelter-side-back", true);
    }

    this.#syncShelterVisuals();
  }

  // Creates four toggleable Rapier colliders along the shelter perimeter so walls block player movement
  #buildShelterWallColliders() {
    const RAPIER = this.physicsEngine.RAPIER;
    const halfW = SHELTER_W / 2;
    const halfD = SHELTER_D / 2;
    const halfH = SHELTER_H / 2;
    const halfThick = 0.09;
    const hasWall = Boolean(this.shelterState.outerWall || this.shelterState.innerWall);

    const wallSpecs = [
      [halfThick, halfH, halfD + halfThick, SHELTER_X - halfW, halfH, SHELTER_Z],
      [halfThick, halfH, halfD + halfThick, SHELTER_X + halfW, halfH, SHELTER_Z],
      [halfW + halfThick, halfH, halfThick, SHELTER_X, halfH, SHELTER_Z - halfD],
      [halfW + halfThick, halfH, halfThick, SHELTER_X, halfH, SHELTER_Z + halfD],
    ];

    this.shelterWallColliders = wallSpecs.map(([hx, hy, hz, x, y, z]) => {
      const collider = this.physicsEngine.world.createCollider(
        RAPIER.ColliderDesc.cuboid(hx, hy, hz).setTranslation(x, y, z),
      );
      collider.setEnabled(hasWall);
      return collider;
    });
  }

  // Checks whether a player's body overlaps the shelter interior or perimeter wall footprint
  #isPlayerInsideShelter(player) {
    if (!player?.mesh) return false;
    const half = player.collider?.halfExtents?.();
    const playerHalfX = (half?.x ?? 0.3) + 0.02;
    const playerHalfZ = (half?.z ?? 0.3) + 0.02;
    const wallHalfThick = 0.09;
    const maxDx = SHELTER_W / 2 + wallHalfThick + playerHalfX;
    const maxDz = SHELTER_D / 2 + wallHalfThick + playerHalfZ;
    const { x, z } = player.mesh.position;
    return Math.abs(x - SHELTER_X) < maxDx && Math.abs(z - SHELTER_Z) < maxDz;
  }

  // Returns true if either player is inside the shelter so walls cannot be built around them
  #isShelterOccupied() {
    return (
      this.#isPlayerInsideShelter(this.player1) ||
      this.#isPlayerInsideShelter(this.player2)
    );
  }

  // Creates transparent red (Player 1) and blue (Player 2) placeholder ghosts for placing and removing shelter parts
  #buildPlacementPreviews() {
    this.previewMaterials = {
      player1: new THREE.MeshBasicMaterial({
        color: 0xd93645,
        transparent: true,
        opacity: 0.35,
        depthWrite: false,
        side: THREE.DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: -2,
      }),
      player2: new THREE.MeshBasicMaterial({
        color: 0x287bd1,
        transparent: true,
        opacity: 0.35,
        depthWrite: false,
        side: THREE.DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: -2,
      }),
    };

    const cloneAsGhost = (source, material, name) => {
      const ghost = source.clone();
      ghost.name = name;
      ghost.visible = false;
      ghost.traverse((child) => {
        if (child.isMesh) {
          child.material = material;
          child.castShadow = false;
          child.receiveShadow = false;
        }
      });
      this.shelter.add(ghost);
      return ghost;
    };

    this.placementPreviews = {
      outerWall: cloneAsGhost(this.outerWallLayer.group, this.previewMaterials.player1, "preview-outer-wall"),
      roof: cloneAsGhost(this.roofMesh, this.previewMaterials.player1, "preview-roof"),
      innerWall: cloneAsGhost(this.innerWallLayer.group, this.previewMaterials.player2, "preview-inner-wall"),
      vents: cloneAsGhost(this.ventBarsGroup, this.previewMaterials.player2, "preview-vents"),
    };
  }

  // Keeps wall ghost panel visibility (solid vs vent-gap) synced with the live wall layers
  #syncPreviewWallModes(hasVents) {
    for (const [previewKey, layer] of [
      ["outerWall", this.outerWallLayer],
      ["innerWall", this.innerWallLayer],
    ]) {
      const previewGroup = this.placementPreviews[previewKey];
      layer.group.children.forEach((sourceChild, index) => {
        const ghostChild = previewGroup.children[index];
        if (ghostChild) {
          ghostChild.visible = hasVents
            ? !layer.solidPanels.includes(sourceChild)
            : !layer.ventedPanels.includes(sourceChild);
        }
      });
    }
  }

  // Shows each player's red/blue ghost only for the primary in-range target (inRange[0])
  #updatePlacementPreviews(elapsedTime) {
    if (this.simulatorState.running) {
      for (const ghost of Object.values(this.placementPreviews)) {
        ghost.visible = false;
      }
      return;
    }

    const p1PrimaryZone = this.player1?.getInRange()?.[0] ?? null;
    const p2PrimaryZone = this.player2?.getInRange()?.[0] ?? null;
    const p1Held = this.heldMaterials.player1;
    const p2Held = this.heldMaterials.player2;
    const { outerWall, innerWall, roof, vents } = this.shelterState;
    const hasWall = Boolean(outerWall || innerWall);
    const occupied = this.#isShelterOccupied();

    const p1CanPlaceOuter = Boolean(p1Held && WALL_MATERIALS.has(p1Held) && !occupied);
    const p1CanPlaceRoof = Boolean(p1Held && WALL_MATERIALS.has(p1Held));
    const p1Empty = !p1Held;
    const p2CanPlaceWall = Boolean(p2Held && WALL_MATERIALS.has(p2Held) && !occupied);
    const p2CanPlaceBars = p2Held === "bars" && !vents && hasWall;
    const p2Empty = !p2Held;

    this.placementPreviews.outerWall.visible =
      p1PrimaryZone === "shelter-side-back" && (p1CanPlaceOuter || (p1Empty && Boolean(outerWall)));

    this.placementPreviews.roof.visible =
      p1PrimaryZone === "shelter-front" && (p1CanPlaceRoof || (p1Empty && Boolean(roof)));

    this.placementPreviews.innerWall.visible =
      p2PrimaryZone === "shelter-front" && (p2CanPlaceWall || (p2Empty && Boolean(innerWall)));

    this.placementPreviews.vents.visible =
      p2PrimaryZone === "shelter-side-back" && (p2CanPlaceBars || (p2Empty && Boolean(vents)));

    const pulse = 0.28 + 0.12 * Math.sin(elapsedTime * 5);
    this.previewMaterials.player1.opacity = pulse;
    this.previewMaterials.player2.opacity = pulse;
  }

  // Updates visibility, vent-gap panel splits, material swatches, and solid wall colliders from shelterState
  #syncShelterVisuals() {
    const { outerWall, innerWall, roof, vents } = this.shelterState;
    const hasVents = Boolean(vents);
    const hasWall = Boolean(outerWall || innerWall);

    if (this.shelterWallColliders) {
      for (const collider of this.shelterWallColliders) {
        collider.setEnabled(hasWall);
      }
      this.physicsEngine?.world?.updateSceneQueries?.();
    }

    const syncWallLayer = (layer, materialKey) => {
      layer.group.visible = Boolean(materialKey);
      const material = materialKey ? this.shelterMaterials[materialKey] : null;
      for (const panel of layer.solidPanels) {
        panel.visible = !hasVents;
        if (material) panel.material = material;
      }
      for (const panel of layer.ventedPanels) {
        panel.visible = hasVents;
        if (material) panel.material = material;
      }
      // Front sill is always visible when the wall is installed
      layer.group.children[0].visible = true;
      if (material) layer.group.children[0].material = material;
    };

    syncWallLayer(this.outerWallLayer, outerWall);
    syncWallLayer(this.innerWallLayer, innerWall);

    this.roofMesh.visible = Boolean(roof);
    if (roof && this.shelterMaterials[roof]) {
      this.roofMesh.material = this.shelterMaterials[roof];
    }

    this.ventBarsGroup.visible = hasVents;
    this.#syncPreviewWallModes(hasVents);
  }

  // Builds a visual swatch (flat sheet or bundled bars) carried in front of a player's hands
  #buildCarriedVisual(materialName) {
    const material = this.baseMaterials[materialName];
    if (!material) return null;

    if (materialName === "bars") {
      const bundle = new THREE.Group();
      const rodGeo = new THREE.CylinderGeometry(0.03, 0.03, 0.7, 10);
      for (let i = 0; i < 4; i++) {
        const rod = new THREE.Mesh(rodGeo, material);
        rod.rotation.z = Math.PI / 2;
        rod.position.set(0, 0, (i - 1.5) * 0.11);
        rod.castShadow = true;
        bundle.add(rod);
      }
      bundle.position.set(0, 0.08, 0.42);
      bundle.userData.noPlayerCollision = true;
      return bundle;
    }

    const sheet = new THREE.Mesh(this.carriedGeometry, material);
    sheet.position.set(0, 0.08, 0.42);
    sheet.castShadow = true;
    sheet.userData.noPlayerCollision = true;
    return sheet;
  }

  // Equips or clears the material carried by a player and syncs the visual mesh attached to their body
  #setHeldMaterial(playerName, materialName) {
    const player = playerName === "player1" ? this.player1 : this.player2;
    this.heldMaterials[playerName] = materialName ?? null;

    const existing = this.carriedMeshes[playerName];
    if (existing) {
      existing.removeFromParent();
      this.carriedMeshes[playerName] = null;
    }

    if (!materialName || !player?.mesh) return;

    const visual = this.#buildCarriedVisual(materialName);
    if (visual) {
      player.mesh.add(visual);
      this.carriedMeshes[playerName] = visual;
    }
  }

  // Resets previous simulator run status when players modify shelter layers
  #resetSimulationReadout() {
    if (this.simulatorState.status === "idle") return;
    this.simulatorState.status = "idle";
    this.simulatorState.statusMessage = "";
    this.simulatorState.simMinutes = 0;
    this.victorTemperature = INITIAL_TEMP_F;
    this.ambientTemperature = INITIAL_TEMP_F;
    this.#updateVictorHeadLight(this.victorTemperature, this.puzzleSolved);
    this.#updateTemperatureDisplay();
  }

  // Installs a held material into a role-assigned shelter slot or picks an existing layer back up into empty hands
  #handleShelterInteract(playerName, zoneName) {
    const held = this.heldMaterials[playerName];

    if (playerName === "player1") {
      // Player 1 manages the Outer Wall (side/back zone) and Roof (front zone)
      const slot = zoneName === "shelter-side-back" ? "outerWall" : "roof";
      const slotLabel = slot === "outerWall" ? "outer_wall" : "roof";
      const current = this.shelterState[slot];

      if (held && WALL_MATERIALS.has(held)) {
        if (slot === "outerWall" && this.#isShelterOccupied()) return;
        this.shelterState[slot] = held;
        this.#setHeldMaterial(playerName, null);
        this.#syncShelterVisuals();
        this.#resetSimulationReadout();
        logger.logAction(`shelter_place_${slotLabel}_${held}`, playerName);
      } else if (!held && current) {
        this.shelterState[slot] = null;
        if (!this.shelterState.outerWall && !this.shelterState.innerWall) {
          this.shelterState.vents = false;
        }
        this.#setHeldMaterial(playerName, current);
        this.#syncShelterVisuals();
        this.#resetSimulationReadout();
        logger.logAction(`shelter_remove_${slotLabel}_${current}`, playerName);
      }
      return;
    }

    // Player 2 manages the Inner Wall (front zone) and Metal Bar Vents (side/back zone)
    if (zoneName === "shelter-front") {
      const current = this.shelterState.innerWall;
      if (held && WALL_MATERIALS.has(held)) {
        if (this.#isShelterOccupied()) return;
        this.shelterState.innerWall = held;
        this.#setHeldMaterial(playerName, null);
        this.#syncShelterVisuals();
        this.#resetSimulationReadout();
        logger.logAction(`shelter_place_inner_wall_${held}`, playerName);
      } else if (!held && current) {
        this.shelterState.innerWall = null;
        if (!this.shelterState.outerWall && !this.shelterState.innerWall) {
          this.shelterState.vents = false;
        }
        this.#setHeldMaterial(playerName, current);
        this.#syncShelterVisuals();
        this.#resetSimulationReadout();
        logger.logAction(`shelter_remove_inner_wall_${current}`, playerName);
      }
      return;
    }

    if (zoneName === "shelter-side-back") {
      const hasWall = Boolean(this.shelterState.outerWall || this.shelterState.innerWall);
      if (held === "bars" && !this.shelterState.vents && hasWall) {
        this.shelterState.vents = true;
        this.#setHeldMaterial(playerName, null);
        this.#syncShelterVisuals();
        this.#resetSimulationReadout();
        logger.logAction("shelter_place_vents_bars", playerName);
      } else if (!held && this.shelterState.vents) {
        this.shelterState.vents = false;
        this.#setHeldMaterial(playerName, "bars");
        this.#syncShelterVisuals();
        this.#resetSimulationReadout();
        logger.logAction("shelter_remove_vents_bars", playerName);
      }
    }
  }

  // Classifies the current shelter build into one of the four thermal outcomes
  #evaluateShelterProfile() {
    const { outerWall, innerWall, roof, vents } = this.shelterState;
    const hasReflectiveOuter = outerWall === "aluminum";
    const hasInsulatingInner = Boolean(innerWall && INSULATING_MATERIALS.has(innerWall));
    const hasProtectiveRoof = Boolean(roof && PROTECTIVE_ROOF_MATERIALS.has(roof));
    const hasTarp = outerWall === "plastic" || innerWall === "plastic" || roof === "plastic";

    // Outcome 4: Optimal reflective outer + insulating inner + protective roof + barred vents (32-35°F all hour)
    if (hasReflectiveOuter && hasInsulatingInner && hasProtectiveRoof && vents) {
      return { outcome: "optimal" };
    }

    // Outcome 1: Sealed reflective box without airflow vents drops below 30°F (unsafe cooling)
    if (hasReflectiveOuter && hasInsulatingInner && hasProtectiveRoof && !vents) {
      return { outcome: "too-cold" };
    }

    // Outcome 3: Reflective outer wall with incomplete roof/inner insulation holds ~34°F initially then drifts >36°F
    if (hasReflectiveOuter) {
      return { outcome: "drifts-hot" };
    }

    // Outcome 2: Unreflective materials (e.g., Cardboard + Cloth, Black Tarp, or open frame) climb toward 49-54°F
    return {
      outcome: "too-hot",
      peakTemp: hasTarp ? 54 : 49,
    };
  }

  // Records co-op simulator console presses and starts the frozen 1-hour test when both interact within 2 seconds
  #handleSimulatorInteract(playerName) {
    logger.logAction("simulator_console_interact", playerName);
    if (this.simulatorState.running) return;

    const now = this.elapsedTime;
    const otherPlayer = playerName === "player1" ? "player2" : "player1";
    this.simulatorState.interactions[playerName] = now;

    const otherTime = this.simulatorState.interactions[otherPlayer];
    if (otherTime !== null && now - otherTime <= SIMULATOR_COOP_WINDOW_SEC) {
      this.#startSimulation();
    }
  }

  // Initializes and begins the frozen 1-hour thermal simulation from 32°F at 00:00
  #startSimulation() {
    const profile = this.#evaluateShelterProfile();
    this.simulatorState.running = true;
    this.simulatorState.status = "running";
    this.simulatorState.simMinutes = 0;
    this.simulatorState.profile = profile;
    this.simulatorState.statusMessage = "RUNNING";
    this.simulatorState.interactions.player1 = null;
    this.simulatorState.interactions.player2 = null;

    this.victorTemperature = INITIAL_TEMP_F;
    this.ambientTemperature = INITIAL_TEMP_F;
    this.#updateVictorHeadLight(this.victorTemperature, false);
    this.#updateTemperatureDisplay();
    logger.logAction(`simulator_started_${profile.outcome}`);
  }

  // Formats simulated minutes (0-60) as HH:MM (00:00 to 01:00)
  #formatSimulatedClock(minutes) {
    const clamped = Math.max(0, Math.min(SIM_TOTAL_MINUTES, Math.floor(minutes)));
    const hrs = Math.floor(clamped / 60).toString().padStart(2, "0");
    const mins = (clamped % 60).toString().padStart(2, "0");
    return `${hrs}:${mins}`;
  }

  // Advances the 1-hour fast-forward thermal simulation, aborting immediately if Victor leaves 30-36°F
  #stepSimulation(deltaTime) {
    const sim = this.simulatorState;

    // Expire unpartnered console trigger after SIMULATOR_COOP_WINDOW_SEC
    if (!sim.running) {
      for (const playerKey of ["player1", "player2"]) {
        const pressedAt = sim.interactions[playerKey];
        if (pressedAt !== null && this.elapsedTime - pressedAt > SIMULATOR_COOP_WINDOW_SEC) {
          sim.interactions[playerKey] = null;
        }
      }
      return;
    }

    const minuteRate = SIM_TOTAL_MINUTES / SIM_DURATION_SEC;
    sim.simMinutes = Math.min(SIM_TOTAL_MINUTES, sim.simMinutes + deltaTime * minuteRate);
    const t = sim.simMinutes / SIM_TOTAL_MINUTES;

    // Ambient greenhouse temperature climbs steadily from 32°F to 68°F across the simulated hour
    this.ambientTemperature = INITIAL_TEMP_F + 36 * t;

    const profile = sim.profile;
    if (profile.outcome === "optimal") {
      this.victorTemperature = INITIAL_TEMP_F + 2.6 * Math.sin(t * Math.PI * 0.85) + 0.6 * t;
    } else if (profile.outcome === "too-cold") {
      this.victorTemperature = INITIAL_TEMP_F - 5.5 * Math.pow(t, 0.9);
    } else if (profile.outcome === "drifts-hot") {
      const initialWarmup = 2.2 * Math.sin(Math.min(t * 2.2, 1) * (Math.PI / 2));
      this.victorTemperature = INITIAL_TEMP_F + initialWarmup + 6.8 * Math.pow(t, 1.7);
    } else {
      this.victorTemperature = INITIAL_TEMP_F + (profile.peakTemp - INITIAL_TEMP_F) * Math.pow(t, 0.85);
    }

    // Abort immediately if Victor crosses outside the 30-36°F safe band
    if (this.victorTemperature < SAFE_MIN_TEMP_F) {
      sim.running = false;
      sim.status = "aborted-cold";
      sim.statusMessage = "FAILED";
      this.#updateVictorHeadLight(this.victorTemperature, false);
      this.#updateTemperatureDisplay();
      logger.logAction(`simulator_failed_too_cold_${Math.round(this.victorTemperature)}f`);
      return;
    }

    if (this.victorTemperature > SAFE_MAX_TEMP_F) {
      sim.running = false;
      sim.status = "aborted-hot";
      sim.statusMessage = "FAILED";
      this.#updateVictorHeadLight(this.victorTemperature, false);
      this.#updateTemperatureDisplay();
      logger.logAction(`simulator_failed_too_hot_${Math.round(this.victorTemperature)}f`);
      return;
    }

    // Full 1-hour test survived within 30-36°F
    if (sim.simMinutes >= SIM_TOTAL_MINUTES) {
      sim.running = false;
      sim.status = "passed";
      sim.statusMessage = "SUCCEEDED";
      this.puzzleSolved = true;
      this.#updateVictorHeadLight(this.victorTemperature, true);
      this.#updateTemperatureDisplay();
      logger.logAction(`simulator_succeeded_${Math.round(this.victorTemperature)}f`);
      return;
    }

    this.#updateVictorHeadLight(this.victorTemperature, false);
    this.#updateTemperatureDisplay();
  }

  // Builds the back-wall canvas monitor displaying Victor's temperature, air temperature, simulated clock, and status
  #buildTemperatureDisplay() {
    const canvas = document.createElement("canvas");
    canvas.width = 1000;
    canvas.height = 500;
    const context = canvas.getContext("2d");
    if (!context) {
      throw new Error("Unable to create the temperature display.");
    }

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    this.temperatureDisplay = {
      context,
      texture,
      lastKey: null,
    };
    this.#updateTemperatureDisplay();

    const display = new THREE.Mesh(
      new THREE.PlaneGeometry(5, 2.5),
      new THREE.MeshBasicMaterial({ map: texture, toneMapped: false }),
    );
    display.name = "temperature-display";
    display.position.set(DISPLAY_X, 2.7, BACK_Z + 0.06);
    this.scene.add(display);
  }

  // Redraws the back-wall temperature display whenever readings, simulated time, or status change
  #updateTemperatureDisplay() {
    if (!this.temperatureDisplay) return;

    const reading = Math.round(this.victorTemperature);
    const ambientReading = Math.round(this.ambientTemperature);
    const clock = this.#formatSimulatedClock(this.simulatorState.simMinutes);
    const { status, statusMessage } = this.simulatorState;
    const key = `${reading}|${ambientReading}|${clock}|${status}|${statusMessage}`;
    if (key === this.temperatureDisplay.lastKey) return;

    const { context, texture } = this.temperatureDisplay;
    const { width, height } = context.canvas;
    const isCold = reading < SAFE_MIN_TEMP_F || status === "aborted-cold";
    const isHot = reading > SAFE_MAX_TEMP_F || status === "aborted-hot";
    const isFailed = status === "aborted-cold" || status === "aborted-hot";

    context.fillStyle = "#182321";
    context.fillRect(0, 0, width, height);

    context.textAlign = "center";
    context.textBaseline = "middle";

    // Row 1: Victor's core temperature
    context.font = "bold 72px sans-serif";
    context.fillStyle = isCold ? "#55b8ff" : isHot ? "#ff5544" : "#55e67a";
    context.fillText(`Victor ${reading}°F`, width / 2, height * 0.24);

    // Row 2: Ambient air temperature and simulated 1-hour clock
    context.font = "bold 64px sans-serif";
    context.fillStyle = "#ffffff";
    context.fillText(`Air ${ambientReading}°F   |   ${clock} / 01:00 hr`, width / 2, height * 0.56);

    // Row 3: Status banner (RUNNING, FAILED, or SUCCEEDED)
    if (statusMessage) {
      context.font = "bold 48px sans-serif";
      context.fillStyle = isFailed
        ? "#ff6b5b"
        : status === "passed"
          ? "#55e67a"
          : "#ffd166";
      context.fillText(statusMessage, width / 2, height * 0.84);
    }

    texture.needsUpdate = true;
    this.temperatureDisplay.lastKey = key;
  }

  // Creates a wide walkable sensor zone under the back-wall display for simultaneous 2-player simulation activation
  #buildSimulatorZone() {
    const consoleSensor = this.#createHitbox(
      3.4,
      1.6,
      1.8,
      v(DISPLAY_X, 0.8, BACK_Z + 1.0),
      "simulator-console-sensor",
    );
    this.registerInteractable(consoleSensor, "simulator-console", true);
  }

  // Builds the back-wall exit doorway, interactable backing collider, and rear exit lane guides
  #setUpExitDoorway() {
    const doorX = 0;
    const doorZ = BACK_Z;
    this.exitDoorPosition = v(doorX, 0, doorZ);
    const doorPanel = addMazeStyleDoor(this.scene, {
      x: doorX,
      y: 0,
      z: doorZ,
      width: OUTDOOR_DOOR_WIDTH,
      height: OUTDOOR_DOOR_HEIGHT,
    });

    const doorBacking = this.#createHitbox(
      OUTDOOR_DOOR_WIDTH,
      OUTDOOR_DOOR_HEIGHT,
      0.4,
      v(doorX, OUTDOOR_DOOR_HEIGHT / 2, doorZ),
      "exit-door-backing",
    );
    this.registerInteractable(doorBacking, "door-exit");

    // Side and rear guide colliders keep players inside the exit lane once the door swings open
    this.addStaticBoxCollider(0.3, WALL_H, EXIT_GUIDE_DEPTH, v(doorX - OUTDOOR_DOOR_WIDTH / 2 - 0.15, WALL_H / 2, doorZ - EXIT_GUIDE_DEPTH / 2));
    this.addStaticBoxCollider(0.3, WALL_H, EXIT_GUIDE_DEPTH, v(doorX + OUTDOOR_DOOR_WIDTH / 2 + 0.15, WALL_H / 2, doorZ - EXIT_GUIDE_DEPTH / 2));
    this.addStaticBoxCollider(OUTDOOR_DOOR_WIDTH, WALL_H, 0.4, v(doorX, WALL_H / 2, doorZ - EXIT_GUIDE_DEPTH));

    this.exitDoor = {
      x: doorX,
      z: doorZ,
      width: OUTDOOR_DOOR_WIDTH,
      height: OUTDOOR_DOOR_HEIGHT,
      panel: doorPanel,
      backing: doorBacking,
      open: false,
      closeAtTime: 0,
      used: false,
      interactions: {
        player1: null,
        player2: null,
      },
    };
  }

  // Determines whether a player has stepped across the doorway threshold into the rear exit lane
  #isPlayerPastDoor(player, door) {
    if (!player?.mesh) return false;
    const { x, z } = player.mesh.position;
    return z <= door.z && Math.abs(x - door.x) <= door.width;
  }

  // Checks whether a player's interaction sensor box overlaps the door backing collider
  #isPlayerInDoorRange(player, door) {
    if (!player?.mesh) return false;
    const zoneHalf = player.zone?.halfExtents?.();
    const doorHalf = door.backing?.userData?.collider?.halfExtents?.();
    if (!zoneHalf || !doorHalf) return false;

    const { x, z } = player.mesh.position;
    return (
      Math.abs(x - door.x) <= doorHalf.x + zoneHalf.x &&
      Math.abs(z - door.z) <= doorHalf.z + zoneHalf.z
    );
  }

  // Keeps both the Three.js mesh and Rapier kinematic body aligned when nudging a player back
  #movePlayerTo(player, x, z) {
    if (!player?.mesh) return;
    player.mesh.position.set(x, player.mesh.position.y, z);
    if (player.body) {
      player.body.setTranslation(player.mesh.position, true);
      player.body.setNextKinematicTranslation(player.mesh.position);
    }
  }

  // Animates the exit door swing, detects when both players cross, and re-locks on timeout
  #doorIsOpen(door, elapsedTime, deltaTime) {
    if (!door) return false;

    if (!door.open) {
      for (const playerKey of ["player1", "player2"]) {
        const pressedAt = door.interactions[playerKey];
        if (pressedAt !== null && elapsedTime - pressedAt > DOOR_COOP_WINDOW_SEC) {
          door.interactions[playerKey] = null;
        }
      }
    }

    const targetAngle = door.open ? DOOR_SWING_ANGLE : 0;
    if (door.panel) {
      door.panel.rotation.y = THREE.MathUtils.lerp(
        door.panel.rotation.y,
        targetAngle,
        Math.min(1, deltaTime * DOOR_SWING_SPEED),
      );
    }

    if (!door.open) return false;

    const p1Past = this.#isPlayerPastDoor(this.player1, door);
    const p2Past = this.#isPlayerPastDoor(this.player2, door);

    // Both players walked through the open exit doorway -> return to the Maze
    if (p1Past && p2Past) {
      door.used = true;
      return true;
    }

    // Timeout reached before both players crossed -> close door, re-lock, and nudge any lone player back
    if (elapsedTime >= door.closeAtTime) {
      door.open = false;
      if (p1Past !== p2Past) {
        const lonePlayer = p1Past ? this.player1 : this.player2;
        this.#movePlayerTo(lonePlayer, door.x, door.z + 2.2);
      }
      door.backing?.userData?.collider?.setEnabled(true);
      for (const player of [this.player1, this.player2]) {
        if (player && this.#isPlayerInDoorRange(player, door) && !player.getInRange().includes("door-exit")) {
          player.getInRange().push("door-exit");
        }
      }
    }

    return false;
  }

  // Checks whether the optional room time limit has expired
  #updateRoomTimer(elapsedTime) {
    if (this.roomTimeLimitSec === null || this.roomTimedOut) return false;
    if (this.roomStartTime === null) {
      this.roomStartTime = elapsedTime;
      return false;
    }
    if (elapsedTime - this.roomStartTime >= this.roomTimeLimitSec) {
      this.roomTimedOut = true;
      return true;
    }
    return false;
  }

  // Loads and tiles the outdoor grass and stone back-wall textures asynchronously
  #loadTextures() {
    Promise.all([
      assetLoader.loadTexture("/textures/Grass.png"),
      assetLoader.loadTexture("/textures/Stonewall.png"),
    ])
      .then(([grassTexture, stoneTexture]) => {
        const tileHeight =
          (TILE_W * grassTexture.image.height) / grassTexture.image.width;
        for (const { material, width, depth } of this.grassSurfaces) {
          const texture = grassTexture.clone();
          texture.colorSpace = THREE.SRGBColorSpace;
          texture.wrapS = texture.wrapT = THREE.MirroredRepeatWrapping;
          texture.repeat.set(width / TILE_W, depth / tileHeight);
          texture.needsUpdate = true;
          material.map = texture;
          material.color.set(0xffffff);
          material.needsUpdate = true;
        }

        const tiledTexture = (baseTexture, width, height, tileWidth) => {
          const texture = baseTexture.clone();
          texture.colorSpace = THREE.SRGBColorSpace;
          texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
          const textureTileHeight =
            (tileWidth * baseTexture.image.height) / baseTexture.image.width;
          texture.repeat.set(width / tileWidth, height / textureTileHeight);
          texture.needsUpdate = true;
          return texture;
        };
        addOutdoorBackWall(this.scene, stoneTexture, tiledTexture, {
          roomWidth: ROOM_W,
          wallHeight: WALL_H,
          backZ: BACK_Z,
          includeDoor: false,
        });
      })
      .catch((error) => {
        console.error("Unable to load the Climate Chamber textures:", error);
        const status = document.getElementById("climate-status");
        if (status) {
          status.textContent =
            "The greenhouse loaded without its grass and stone textures. Check Grass.png and Stonewall.png.";
        }
      });
  }

  // Spawns Player 1 (Red) and Player 2 (Blue) near the front of the greenhouse
  setUpPlayers() {
    const geometry = new THREE.CapsuleGeometry(0.3, 1, 8, 8);
    geometry.computeBoundingBox();
    const spawnHeight = -geometry.boundingBox.min.y + 0.1;
    const materialR = mat(0xff0000);
    const materialB = mat(0x0000ff);

    const mesh1 = new THREE.Mesh(geometry, materialR);
    mesh1.castShadow = true;
    mesh1.position.set(-5, spawnHeight - 0.1, 7);
    this.scene.add(mesh1);

    const mesh2 = new THREE.Mesh(geometry, materialB);
    mesh2.castShadow = true;
    mesh2.position.set(5, spawnHeight - 0.1, 7);
    this.scene.add(mesh2);

    this.setPlayer1(Player.withModel(mesh1, "player1", 0xd93645));
    this.setPlayer2(Player.withModel(mesh2, "player2", 0x287bd1));
  }

  // Attaches Rapier physics, character controller, shelter wall colliders, and queued interactable sensors
  enablePhysics(physicsEngine) {
    this.physicsEngine = physicsEngine;
    this.physicsEngine.addScene(this.scene);

    this.#buildShelterWallColliders();

    this.player1.enablePhysics(this.physicsEngine);
    this.player2.enablePhysics(this.physicsEngine);

    this.controller = new PlayerController(this.physicsEngine);
    this.controller.acticateImpulsesToDynamicBodies(3);

    this.initInteractables();
  }

  // Handles material pickup, role-split shelter building, co-op simulator activation, and co-op exit door unlock
  interact(playerName, actionType) {
    if (this.simulatorState.running) return null;

    const isValidAction =
      (playerName === "player1" && actionType === 0) ||
      (playerName === "player2" && actionType === 1);
    if (!isValidAction) return null;

    const player = playerName === "player1" ? this.player1 : this.player2;
    const inRange = player?.getInRange() ?? [];
    const primaryTarget = inRange[0] ?? null;
    if (!primaryTarget) return null;

    // Log and handle co-op exit door presses once the shelter test has succeeded
    if (inRange.includes("door-exit") && this.exitDoor) {
      logger.logAction("door_interact_exit", playerName);

      if (!this.puzzleSolved || this.exitDoor.used || this.exitDoor.open) {
        return null;
      }

      const now = this.elapsedTime;
      this.exitDoor.interactions[playerName] = now;
      const { player1: p1Time, player2: p2Time } = this.exitDoor.interactions;

      if (
        p1Time !== null &&
        p2Time !== null &&
        Math.abs(p1Time - p2Time) <= DOOR_COOP_WINDOW_SEC &&
        this.player1?.getInRange().includes("door-exit") &&
        this.player2?.getInRange().includes("door-exit")
      ) {
        this.exitDoor.interactions.player1 = null;
        this.exitDoor.interactions.player2 = null;
        this.exitDoor.open = true;
        this.exitDoor.closeAtTime = now + DOOR_OPEN_DURATION_SEC;
        this.exitDoor.backing?.userData?.collider?.setEnabled(false);
        logger.logAction("door_unlocked_exit");
      }
      return null;
    }

    // Trigger the back-wall 1-hour thermal simulator when standing in its sensor zone
    if (inRange.includes("simulator-console")) {
      this.#handleSimulatorInteract(playerName);
      return null;
    }

    // Pick up, swap, or return materials when interacting with the primary material pile in range
    if (primaryTarget.startsWith("material-")) {
      const materialName = primaryTarget.slice("material-".length);
      const currentHeld = this.heldMaterials[playerName];
      if (currentHeld === materialName) {
        this.#setHeldMaterial(playerName, null);
        logger.logAction(`material_return_${materialName}`, playerName);
      } else if (currentHeld) {
        this.#setHeldMaterial(playerName, materialName);
        logger.logAction(`material_swap_${currentHeld}_to_${materialName}`, playerName);
      } else {
        this.#setHeldMaterial(playerName, materialName);
        logger.logAction(`material_pickup_${materialName}`, playerName);
      }
      return null;
    }

    // Install or pick up shelter layers according to the primary shelter zone in range
    if (primaryTarget === "shelter-front" || primaryTarget === "shelter-side-back") {
      this.#handleShelterInteract(playerName, primaryTarget);
      return null;
    }

    return null;
  }

  // Updates room timer, player movement (frozen during simulation), placement previews, simulation, and exit door
  animate(elapsedTime, deltaTime, inputs) {
    this.elapsedTime = elapsedTime;

    if (this.#updateRoomTimer(elapsedTime)) {
      return { switchRoom: "maze" };
    }

    if (!this.simulatorState.running && inputs?.movements) {
      this.movePlayers(deltaTime, inputs.movements);
    }

    this.#updatePlacementPreviews(elapsedTime);
    this.#stepSimulation(deltaTime);

    if (this.#doorIsOpen(this.exitDoor, elapsedTime, deltaTime)) {
      return { switchRoom: "maze" };
    }

    return null;
  }
}

export default ClimateChamber;