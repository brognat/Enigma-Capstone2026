import * as THREE from "three";
import Player, { createVictor } from "../game/core/Player.js";
import PlayerController from "../game/core/PlayerController.js";
import BaseRoom from "./BaseRoom.js";
import { addOutdoorBackWall, OUTDOOR_DOOR_WIDTH, OUTDOOR_DOOR_HEIGHT } from "./OutdoorBackWall.js";
import { addOutdoorForest } from "./OutdoorForest.js";
import { addMazeStyleDoor } from "./Door.js";
import { assetLoader } from "../game/core/AssetLoader.js";

const ROOM_W = 26;
const ROOM_D = 16;
const WALL_H = 5;
const BACK_Z = -ROOM_D / 2;
const TILE_W = 2.5;
const INITIAL_TEMP_F = 32;
const SHELTER_X = 0;
const SHELTER_Z = -1;
const SHELTER_W = 3.6;
const SHELTER_D = 2.4;
const SHELTER_H = 2.3;
const PILE_Z = 3.4;
const PILE_SPACING = 4.2;
const DISPLAY_X = -7.2;
const EXIT_GUIDE_DEPTH = 4;

class ClimateChamber extends BaseRoom {
  // Initializes room state, shelter layer slots, baseline temperatures, and builds the 3D scene
  constructor(canvasWidth, canvasHeight, timeLimitMinutes = -1) {
    super(canvasWidth, canvasHeight);
    this.roomTimeLimitMinutes = timeLimitMinutes;
    this.victorTemperature = INITIAL_TEMP_F;
    this.ambientTemperature = INITIAL_TEMP_F;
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
    this.exitDoor = null;
    this.build();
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
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(ROOM_W, ROOM_D),
      new THREE.MeshStandardMaterial({ color: 0xb9ac91, roughness: 0.95 }),
    );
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
      const material = new THREE.MeshStandardMaterial({
        color: 0x68845b,
        roughness: 0.95,
      });
      const grass = new THREE.Mesh(new THREE.PlaneGeometry(width, depth), material);
      grass.name = "outside-grass";
      grass.rotation.x = -Math.PI / 2;
      grass.position.set(x, -0.02, z);
      grass.receiveShadow = true;
      this.scene.add(grass);
      this.grassSurfaces.push({ material, width, depth });
    }
  }

  // Builds decorative raised timber planters along the side walls and terracotta pots near the back wall
  #buildPlanters() {
    const timber = new THREE.MeshStandardMaterial({ color: 0x785034, roughness: 0.95 });
    const soil = new THREE.MeshStandardMaterial({ color: 0x3e291b, roughness: 1 });
    const leafMaterial = new THREE.MeshStandardMaterial({ color: 0x477b32, roughness: 0.9 });
    const terracotta = new THREE.MeshStandardMaterial({ color: 0xad5d3c, roughness: 0.95 });
    const leafGeometry = new THREE.SphereGeometry(1, 10, 8);
    const addPlant = (group, x, y, z) => {
      for (const side of [-1, 1]) {
        const leaf = new THREE.Mesh(leafGeometry, leafMaterial);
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
        this.addStaticBoxCollider(1.8, 1.0, 3.4, new THREE.Vector3(x, 0.5, z), 0, "soil-planter-collider");
      }
    }

    for (const x of [-9, -4.5, 4.5, 9]) {
      const pot = new THREE.Group();
      pot.name = "terracotta-planter";
      pot.position.set(x, 0, -6.7);
      const body = new THREE.Mesh(
        new THREE.CylinderGeometry(0.55, 0.38, 0.7, 20, 1, true),
        terracotta,
      );
      body.position.y = 0.35;
      body.material.side = THREE.DoubleSide;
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
      this.addStaticBoxCollider(1.1, 1.2, 1.1, new THREE.Vector3(x, 0.6, -6.7), 0, "terracotta-pot-collider");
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
    const frame = new THREE.MeshStandardMaterial({
      color: 0x738a7b,
      metalness: 0.65,
      roughness: 0.45,
    });
    const panelWidth = ROOM_D / 6;
    const panelHeight = WALL_H / 2;
    const panelGeometry = new THREE.PlaneGeometry(
      panelWidth - 0.07,
      panelHeight - 0.07,
    );

    for (const x of [-ROOM_W / 2, ROOM_W / 2]) {
      const wall = new THREE.Group();
      wall.position.x = x;
      wall.rotation.y = x < 0 ? Math.PI / 2 : -Math.PI / 2;
      for (let column = 0; column < 6; column++) {
        for (let row = 0; row < 2; row++) {
          const pane = new THREE.Mesh(panelGeometry, glass);
          pane.name = "greenhouse-glass-panel";
          pane.userData.playerWall = true;
          pane.position.set(
            -ROOM_D / 2 + (column + 0.5) * panelWidth,
            (row + 0.5) * panelHeight,
            0,
          );
          wall.add(pane);
        }
      }
      const addFrame = (width, height, px, py) => {
        const rail = new THREE.Mesh(new THREE.BoxGeometry(width, height, 0.08), frame);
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

    this.addStaticBoxCollider(0.2, WALL_H, ROOM_D, new THREE.Vector3(-ROOM_W / 2, WALL_H / 2, 0), 0, "left-glass-wall-collider");
    this.addStaticBoxCollider(0.2, WALL_H, ROOM_D, new THREE.Vector3(ROOM_W / 2, WALL_H / 2, 0), 0, "right-glass-wall-collider");
    const sideWidth = (ROOM_W - OUTDOOR_DOOR_WIDTH) / 2;
    for (const side of [-1, 1]) {
      this.addStaticBoxCollider(sideWidth, WALL_H, 0.3,
        new THREE.Vector3(side * (OUTDOOR_DOOR_WIDTH + sideWidth) / 2, WALL_H / 2, BACK_Z),
        0, "back-wall-collider");
    }
    this.addStaticBoxCollider(OUTDOOR_DOOR_WIDTH, WALL_H - OUTDOOR_DOOR_HEIGHT, 0.3,
      new THREE.Vector3(0, (WALL_H + OUTDOOR_DOOR_HEIGHT) / 2, BACK_Z), 0, "back-wall-top-collider");
    this.addStaticBoxCollider(ROOM_W, WALL_H, 0.3, new THREE.Vector3(0, WALL_H / 2, ROOM_D / 2), 0, "front-wall-collider");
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
    this.addStaticBoxCollider(0.8, 1.8, 0.5, new THREE.Vector3(SHELTER_X, 0.9, SHELTER_Z), 0, "victor-collider");
  }

  // Tints Victor's head light and skin emissive color for cold (<30°F), safe (30-36°F), or hot (>36°F) states
  #updateVictorHeadLight(temperature, shelterCorrect) {
    const cold = THREE.MathUtils.clamp((30 - temperature) / 3, 0, 1);
    const hot = THREE.MathUtils.clamp((temperature - 36) / 6, 0, 1);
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
  #createHitbox(width, height, depth, x, y, z, name = "") {
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(width, height, depth),
      new THREE.MeshBasicMaterial({ visible: false }),
    );
    mesh.position.set(x, y, z);
    if (name) mesh.name = name;
    this.scene.add(mesh);
    return mesh;
  }

  // Builds five spaced material piles with solid bases and non-overlapping walkable interaction sensors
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

    const aluminum = new THREE.MeshStandardMaterial({
      color: 0xe3e9ee, metalness: 0.95, roughness: 0.12,
      envMap: reflection, envMapIntensity: 1.1,
    });
    const tarp = new THREE.MeshStandardMaterial({
      color: 0x25282b, roughness: 0.9,
    });
    const cloth = new THREE.MeshStandardMaterial({
      color: 0xc4ab7b, roughness: 1,
    });
    const cardboard = new THREE.MeshStandardMaterial({
      color: 0xa67b50, roughness: 0.95,
    });
    const bars = new THREE.MeshStandardMaterial({
      color: 0x4b535e, metalness: 0.85, roughness: 0.3,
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

    const weave = new THREE.MeshStandardMaterial({ color: 0x8e7953, roughness: 1 });
    const seam = new THREE.MeshStandardMaterial({ color: 0x7d5834, roughness: 0.95 });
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
      { material: "aluminum", object: panels, x: aluminumX, colliderW: 1.85, colliderH: 0.6 },
      { material: "plastic", object: tarps, x: tarpX, colliderW: 1.75, colliderH: 0.8 },
      { material: "cloth", object: shadeCloth, x: clothX, colliderW: 1.75, colliderH: 0.5 },
      { material: "cardboard", object: cardboardPile, x: cardboardX, colliderW: 1.75, colliderH: 0.55 },
      { material: "bars", object: barsPile, x: barsX, colliderW: 1.75, colliderH: 0.35 },
    ];

    // Attach tight solid colliders and wide-spaced walkable sensor zones so adjacent piles never overlap
    this.materialPiles = pileEntries.map((entry) => {
      this.addStaticBoxCollider(
        entry.colliderW,
        entry.colliderH,
        1.25,
        new THREE.Vector3(entry.x, entry.colliderH / 2, PILE_Z),
        0,
        `${entry.material}-pile-collider`,
      );
      const sensor = this.#createHitbox(
        2.2,
        1.6,
        1.85,
        entry.x,
        0.8,
        PILE_Z,
        `material-${entry.material}-sensor`,
      );
      this.registerInteractable(sensor, `material-${entry.material}`, true);
      return { ...entry, sensor };
    });
  }

  // Builds the wooden shelter frame, layer meshes (outer wall, inner wall, roof, barred vents), and two interaction zones
  #buildShelter() {
    this.shelter = new THREE.Group();
    this.shelter.name = "victor-shelter";
    this.shelter.position.set(SHELTER_X, 0, SHELTER_Z);
    this.shelter.userData.noPlayerCollision = true;

    const frameMaterial = new THREE.MeshStandardMaterial({ color: 0x806546, roughness: 0.9 });
    const halfW = SHELTER_W / 2;
    const halfD = SHELTER_D / 2;
    for (const x of [-halfW, halfW]) {
      for (const z of [-halfD, halfD]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.1, SHELTER_H, 0.1), frameMaterial);
        post.position.set(x, SHELTER_H / 2, z);
        post.castShadow = true;
        this.shelter.add(post);
      }
    }

    const defaultCover = this.shelterMaterials.cloth;

    // Outer wall layer wrapping left, right, back, and a low cutaway front sill so Victor stays visible
    this.outerWallGroup = new THREE.Group();
    this.outerWallGroup.name = "shelter-outer-wall";
    const addOuterPanel = (w, h, d, x, y, z) => {
      const panel = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), defaultCover);
      panel.position.set(x, y, z);
      panel.castShadow = true;
      panel.receiveShadow = true;
      this.outerWallGroup.add(panel);
    };
    addOuterPanel(0.06, SHELTER_H - 0.1, SHELTER_D, -halfW - 0.04, SHELTER_H / 2, 0);
    addOuterPanel(0.06, SHELTER_H - 0.1, SHELTER_D, halfW + 0.04, SHELTER_H / 2, 0);
    addOuterPanel(SHELTER_W, SHELTER_H - 0.1, 0.06, 0, SHELTER_H / 2, -halfD - 0.04);
    addOuterPanel(SHELTER_W, 0.55, 0.06, 0, 0.275, halfD + 0.04);
    this.shelter.add(this.outerWallGroup);

    // Inner wall layer slightly inset inside the wooden posts for thermal insulation
    this.innerWallGroup = new THREE.Group();
    this.innerWallGroup.name = "shelter-inner-wall";
    const innerH = SHELTER_H - 0.25;
    const addInnerPanel = (w, h, d, x, y, z) => {
      const panel = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), defaultCover);
      panel.position.set(x, y, z);
      panel.castShadow = true;
      panel.receiveShadow = true;
      this.innerWallGroup.add(panel);
    };
    addInnerPanel(0.07, innerH, SHELTER_D - 0.18, -halfW + 0.08, innerH / 2, 0);
    addInnerPanel(0.07, innerH, SHELTER_D - 0.18, halfW - 0.08, innerH / 2, 0);
    addInnerPanel(SHELTER_W - 0.18, innerH, 0.07, 0, innerH / 2, -halfD + 0.08);
    addInnerPanel(SHELTER_W - 0.18, 0.45, 0.07, 0, 0.225, halfD - 0.08);
    this.shelter.add(this.innerWallGroup);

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

    // Prison-style metal bar vents along the side and back openings to allow warm air circulation
    this.ventBarsGroup = new THREE.Group();
    this.ventBarsGroup.name = "shelter-vent-bars";
    const ventBarMat = this.baseMaterials.bars;
    const ventBarGeo = new THREE.CylinderGeometry(0.025, 0.025, SHELTER_H - 0.15, 10);
    for (const sideX of [-halfW - 0.09, halfW + 0.09]) {
      for (let i = 0; i < 7; i++) {
        const bar = new THREE.Mesh(ventBarGeo, ventBarMat);
        bar.position.set(sideX, SHELTER_H / 2, -halfD + 0.25 + i * ((SHELTER_D - 0.5) / 6));
        bar.castShadow = true;
        this.ventBarsGroup.add(bar);
      }
    }
    for (let i = 0; i < 9; i++) {
      const bar = new THREE.Mesh(ventBarGeo, ventBarMat);
      bar.position.set(-halfW + 0.3 + i * ((SHELTER_W - 0.6) / 8), SHELTER_H / 2, -halfD - 0.09);
      bar.castShadow = true;
      this.ventBarsGroup.add(bar);
    }
    this.shelter.add(this.ventBarsGroup);

    this.shelterGeometry = new THREE.BoxGeometry(1, 1, 1);
    this.carriedGeometry = new THREE.BoxGeometry(0.75, 0.08, 0.55);
    this.scene.add(this.shelter);

    // Front interaction zone (Player 1 -> Roof, Player 2 -> Inner Wall)
    const frontSensor = this.#createHitbox(
      2.4,
      1.6,
      0.7,
      SHELTER_X,
      0.8,
      SHELTER_Z + halfD + 0.45,
      "shelter-front-sensor",
    );
    this.registerInteractable(frontSensor, "shelter-front", true);

    // Side & back U-shaped interaction zone (Player 1 -> Outer Wall, Player 2 -> Metal Bar Vents)
    const sideSensors = [
      [0.7, 1.6, 2.2, SHELTER_X - halfW - 0.45, 0.8, SHELTER_Z - 0.2, "shelter-left-sensor"],
      [0.7, 1.6, 2.2, SHELTER_X + halfW + 0.45, 0.8, SHELTER_Z - 0.2, "shelter-right-sensor"],
      [3.6, 1.6, 0.7, SHELTER_X, 0.8, SHELTER_Z - halfD - 0.45, "shelter-back-sensor"],
    ];
    for (const [w, h, d, x, y, z, name] of sideSensors) {
      const sensor = this.#createHitbox(w, h, d, x, y, z, name);
      this.registerInteractable(sensor, "shelter-side-back", true);
    }

    this.#syncShelterVisuals();
  }

  // Updates visibility and material swatches of the outer wall, inner wall, roof, and barred vents from shelterState
  #syncShelterVisuals() {
    const { outerWall, innerWall, roof, vents } = this.shelterState;

    this.outerWallGroup.visible = Boolean(outerWall);
    if (outerWall && this.shelterMaterials[outerWall]) {
      for (const panel of this.outerWallGroup.children) {
        panel.material = this.shelterMaterials[outerWall];
      }
    }

    this.innerWallGroup.visible = Boolean(innerWall);
    if (innerWall && this.shelterMaterials[innerWall]) {
      for (const panel of this.innerWallGroup.children) {
        panel.material = this.shelterMaterials[innerWall];
      }
    }

    this.roofMesh.visible = Boolean(roof);
    if (roof && this.shelterMaterials[roof]) {
      this.roofMesh.material = this.shelterMaterials[roof];
    }

    this.ventBarsGroup.visible = Boolean(vents);
  }

  // Builds the back-wall canvas monitor displaying Victor's temperature and ambient greenhouse air temperature
  #buildTemperatureDisplay() {
    const canvas = document.createElement("canvas");
    canvas.width = 512;
    canvas.height = 192;
    const context = canvas.getContext("2d");
    if (!context) {
      throw new Error("Unable to create the temperature display.");
    }
    context.font = "bold 64px sans-serif";
    context.textAlign = "center";
    context.textBaseline = "middle";

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    this.temperatureDisplay = { context, texture, reading: null, ambientReading: null };
    this.#updateTemperatureDisplay(this.victorTemperature, this.ambientTemperature);
    const display = new THREE.Mesh(
      new THREE.PlaneGeometry(3.4, 1.25),
      new THREE.MeshBasicMaterial({ map: texture, toneMapped: false }),
    );
    display.name = "temperature-display";
    display.position.set(DISPLAY_X, 2.7, BACK_Z + 0.06);
    this.scene.add(display);
  }

  // Redraws the back-wall temperature display whenever Victor's or the ambient air reading changes
  #updateTemperatureDisplay(temperature, ambientTemperature) {
    const reading = Math.round(temperature).toString();
    const ambientReading = Math.round(ambientTemperature).toString();
    if (reading === this.temperatureDisplay.reading &&
      ambientReading === this.temperatureDisplay.ambientReading) {
      return;
    }
    const { context, texture } = this.temperatureDisplay;
    const { width, height } = context.canvas;
    const isCold = Number(reading) < 30;
    const isHot = Number(reading) > 36;
    context.fillStyle = "#182321";
    context.fillRect(0, 0, width, height);
    context.fillStyle = isCold ? "#55b8ff" : isHot ? "#ff5544" : "#55e67a";
    context.fillText(`Victor ${reading}°F`, width / 2, height * 0.32);
    context.fillStyle = "#ffffff";
    context.fillText(`Air ${ambientReading}°F`, width / 2, height * 0.76);
    texture.needsUpdate = true;
    this.temperatureDisplay.reading = reading;
    this.temperatureDisplay.ambientReading = ambientReading;
  }

  // Creates a wide walkable sensor zone under the back-wall display for simultaneous 2-player simulation activation
  #buildSimulatorZone() {
    const consoleSensor = this.#createHitbox(
      3.4,
      1.6,
      1.8,
      DISPLAY_X,
      0.8,
      BACK_Z + 1.0,
      "simulator-console-sensor",
    );
    this.registerInteractable(consoleSensor, "simulator-console", true);
  }

  // Builds the back-wall exit doorway, interactable backing collider, and rear exit lane guides
  #setUpExitDoorway() {
    const doorX = 0;
    const doorZ = BACK_Z;
    this.exitDoorPosition = new THREE.Vector3(doorX, 0, doorZ);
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
      doorX,
      OUTDOOR_DOOR_HEIGHT / 2,
      doorZ,
      "exit-door-backing",
    );
    this.registerInteractable(doorBacking, "door-exit");

    // Side and rear guide colliders keep players inside the exit lane once the door swings open
    this.addStaticBoxCollider(0.3, WALL_H, EXIT_GUIDE_DEPTH, new THREE.Vector3(doorX - OUTDOOR_DOOR_WIDTH / 2 - 0.15, WALL_H / 2, doorZ - EXIT_GUIDE_DEPTH / 2));
    this.addStaticBoxCollider(0.3, WALL_H, EXIT_GUIDE_DEPTH, new THREE.Vector3(doorX + OUTDOOR_DOOR_WIDTH / 2 + 0.15, WALL_H / 2, doorZ - EXIT_GUIDE_DEPTH / 2));
    this.addStaticBoxCollider(OUTDOOR_DOOR_WIDTH, WALL_H, 0.4, new THREE.Vector3(doorX, WALL_H / 2, doorZ - EXIT_GUIDE_DEPTH));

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
    const materialR = new THREE.MeshStandardMaterial({ color: 0xff0000 });
    const materialB = new THREE.MeshStandardMaterial({ color: 0x0000ff });

    const mesh1 = new THREE.Mesh(geometry, materialR);
    mesh1.castShadow = true;
    mesh1.position.set(-5, spawnHeight -0.1, 7);
    this.scene.add(mesh1);

    const mesh2 = new THREE.Mesh(geometry, materialB);
    mesh2.castShadow = true;
    mesh2.position.set(5, spawnHeight -0.1, 7);
    this.scene.add(mesh2);

    this.setPlayer1(Player.withModel(mesh1, "player1", 0xd93645));
    this.setPlayer2(Player.withModel(mesh2, "player2", 0x287bd1));
  }

  // Attaches Rapier physics, character controller, and queued interactable sensors/colliders
  enablePhysics(physicsEngine) {
    this.physicsEngine = physicsEngine;
    this.physicsEngine.addScene(this.scene);

    this.player1.enablePhysics(this.physicsEngine);
    this.player2.enablePhysics(this.physicsEngine);

    this.controller = new PlayerController(this.physicsEngine);
    this.controller.acticateImpulsesToDynamicBodies(3);

    this.initInteractables();
  }

  // Updates per-frame room animation and simulation state
  animate(elapsedTime, deltaTime, inputs) {
    return null;
  }
}

export default ClimateChamber;