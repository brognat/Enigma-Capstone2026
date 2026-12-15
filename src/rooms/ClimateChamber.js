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

class ClimateChamber extends BaseRoom {
  constructor(canvasWidth, canvasHeight) {
    super(canvasWidth, canvasHeight);
    this.build();
  }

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
    this.setUpPlayers();
    this.exitDoor = addMazeStyleDoor(this.scene, {
      x: 0, z: BACK_Z, width: OUTDOOR_DOOR_WIDTH, height: OUTDOOR_DOOR_HEIGHT,
    });
    this.#loadTextures();
  }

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

  #buildVictor() {
    const victor = createVictor();
    victor.name = "Victor";
    victor.position.set(0, 0, -1);
    const head = victor.getObjectByName("victor-head");
    this.victorHead = head;
    this.victorSkinColor = head.material.color.clone();
    this.victorHeadLight = new THREE.PointLight(0x287dff, 0, 1.8, 2);
    this.victorHeadLight.name = "victor-temperature-light";
    this.victorHeadLight.position.set(0, 0.15, 0.35);
    head.add(this.victorHeadLight);
    this.#updateVictorHeadLight(95, false);

    this.scene.add(victor);
    this.addStaticBoxCollider(0.8, 1.8, 0.5, new THREE.Vector3(0, 0.9, -1), 0, "victor-collider");
  }

  #updateVictorHeadLight(temperature, shelterCorrect) {
    const cold = THREE.MathUtils.clamp((97 - temperature) / 2, 0, 1);
    const hot = THREE.MathUtils.clamp((temperature - 99) / 2, 0, 1);
    const strength = shelterCorrect ? 1 : Math.max(cold, hot);
    this.victorHeadLight.color.set(shelterCorrect ? 0x32d85a : cold > 0 ? 0x287dff : 0xff3018);
    this.victorHeadLight.intensity = strength * 1.2;
    this.victorHeadLight.visible = strength > 0;
    const material = this.victorHead.material;
    material.color.copy(this.victorSkinColor).lerp(this.victorHeadLight.color, strength * (cold > 0 && !shelterCorrect ? 0.85 : 0.65));
    material.emissive.copy(this.victorHeadLight.color);
    material.emissiveIntensity = strength * 0.35;
  }

  #buildMaterialPiles() {
    const reflectionCanvas = document.createElement("canvas");
    reflectionCanvas.width = 128;
    reflectionCanvas.height = 64;
    const context = reflectionCanvas.getContext("2d");
    if (!context) {
      throw new Error("Unable to create the aluminum reflection texture.");
    }
    // A simple sky/ground reflection keeps polished metal from looking dark.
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
    this.shelterMaterials = Object.fromEntries(
      Object.entries({ aluminum, plastic: tarp, cloth }).map(([name, material]) => {
        const cover = material.clone();
        cover.transparent = true;
        cover.opacity = 0.8;
        cover.depthWrite = false;
        return [name, cover];
      }),
    );
    const weave = new THREE.MeshStandardMaterial({
      color: 0x8e7953, roughness: 1,
    });
    const addBox = (group, width, height, depth, material, x, y, z) => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), material);
      mesh.position.set(x, y, z);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      group.add(mesh);
      return mesh;
    };
    const createPile = (name, x) => {
      const pile = new THREE.Group();
      pile.name = name;
      pile.position.set(x, 0, 2.5);
      this.scene.add(pile);
      return pile;
    };

    const panels = createPile("reflective-aluminum-panel-pile", -7);
    for (let layer = 0; layer < 4; layer++) {
      const sheet = new THREE.Group();
      sheet.position.set(layer % 2 * 0.12, 0.05 + layer * 0.12, 0);
      sheet.rotation.y = (layer % 2 === 0 ? -1 : 1) * 0.06;
      panels.add(sheet);
      addBox(sheet, 1.9, 0.04, 1.3, aluminum, 0, 0, 0);
      for (let ridge = 0; ridge < 7; ridge++) {
        addBox(sheet, 0.06, 0.05, 1.3, aluminum, (ridge - 3) * 0.26, 0.04, 0);
      }
    }
    this.aluminumPanel = panels.children[0];

    const tarps = createPile("black-tarp-roll-pile", -4.3);
    const rollGeometry = new THREE.CylinderGeometry(0.22, 0.22, 1.8, 16);
    const bandGeometry = new THREE.CylinderGeometry(0.23, 0.23, 0.08, 16);
    for (const [y, z] of [[0.22, -0.46], [0.22, 0], [0.22, 0.46], [0.6, -0.23], [0.6, 0.23]]) {
      const roll = new THREE.Mesh(rollGeometry, tarp);
      roll.rotation.z = Math.PI / 2;
      roll.position.set(0, y, z);
      roll.castShadow = true;
      roll.receiveShadow = true;
      for (const offset of [-0.55, 0.55]) {
        const band = new THREE.Mesh(bandGeometry, cloth);
        band.position.y = offset;
        band.castShadow = true;
        roll.add(band);
      }
      tarps.add(roll);
    }

    const shadeCloth = createPile("woven-shade-cloth-pile", -1.6);
    for (let layer = 0; layer < 3; layer++) {
      const x = layer % 2 * 0.12;
      const y = 0.07 + layer * 0.14;
      addBox(shadeCloth, 1.7, 0.14, 1.2, cloth, x, y, 0);
      for (let thread = 0; thread < 8; thread++) {
        addBox(shadeCloth, 0.018, 0.008, 1.16, weave,
          x - 0.73 + thread * 0.21, y + 0.074, 0);
      }
      for (let thread = 0; thread < 6; thread++) {
        addBox(shadeCloth, 1.66, 0.008, 0.018, weave,
          x, y + 0.078, -0.5 + thread * 0.2);
      }
    }

    this.addStaticBoxCollider(2.1, 0.6, 1.4, new THREE.Vector3(-7, 0.3, 2.5), 0, "aluminum-pile-collider");
    this.addStaticBoxCollider(1.9, 0.85, 1.4, new THREE.Vector3(-4.3, 0.425, 2.5), 0, "tarp-pile-collider");
    this.addStaticBoxCollider(1.9, 0.5, 1.3, new THREE.Vector3(-1.6, 0.25, 2.5), 0, "shade-cloth-pile-collider");
    this.materialPiles = [
      { material: "aluminum", object: panels },
      { material: "plastic", object: tarps },
      { material: "cloth", object: shadeCloth },
    ];
  }

  #buildShelter() {
    this.shelter = new THREE.Group();
    this.shelter.name = "victor-shelter";
    this.shelter.position.set(0, 0, -1);
    this.shelter.userData.noPlayerCollision = true;
    const frameMaterial = new THREE.MeshStandardMaterial({ color: 0x806546, roughness: 0.9 });
    for (const x of [-1.8, 1.8]) {
      for (const z of [-1.2, 1.2]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.1, 2.3, 0.1), frameMaterial);
        post.position.set(x, 1.15, z);
        post.castShadow = true;
        this.shelter.add(post);
      }
    }
    this.shelterGeometry = new THREE.BoxGeometry(1, 1, 1);
    this.carriedGeometry = new THREE.BoxGeometry(0.9, 0.08, 0.65);
    this.scene.add(this.shelter);
  }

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
    this.temperatureDisplay = { context, texture, reading: null };
    this.#updateTemperatureDisplay(95, 80);
    const display = new THREE.Mesh(
      new THREE.PlaneGeometry(3.4, 1.25),
      new THREE.MeshBasicMaterial({ map: texture, toneMapped: false }),
    );
    display.name = "temperature-display";
    display.position.set(-7.2, 2.7, BACK_Z + 0.06);
    this.scene.add(display);
  }

  #updateTemperatureDisplay(temperature, ambientTemperature) {
    const reading = Math.round(temperature).toString();
    const ambientReading = Math.round(ambientTemperature).toString();
    if (reading === this.temperatureDisplay.reading &&
      ambientReading === this.temperatureDisplay.ambientReading) {
      return;
    }
    const { context, texture } = this.temperatureDisplay;
    const { width, height } = context.canvas;
    const progress = THREE.MathUtils.clamp((Number(reading) - 95) / 10, 0, 1);
    context.fillStyle = "#182321";
    context.fillRect(0, 0, width, height);
    context.fillStyle = `hsl(${200 * (1 - progress)}, 100%, ${78 - 23 * progress}%)`;
    context.fillText(`Victor ${reading}°F`, width / 2, height * 0.32);
    context.fillStyle = "#ffffff";
    context.fillText(`Air ${ambientReading}°F`, width / 2, height * 0.76);
    texture.needsUpdate = true;
    this.temperatureDisplay.reading = reading;
    this.temperatureDisplay.ambientReading = ambientReading;
  }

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

  setUpPlayers() {
    const geometry = new THREE.CapsuleGeometry(0.3, 1, 8, 8);
    const materialR = new THREE.MeshStandardMaterial({ color: 0xff0000 });
    const materialB = new THREE.MeshStandardMaterial({ color: 0x0000ff });

    const mesh1 = new THREE.Mesh(geometry, materialR);
    mesh1.castShadow = true;
    mesh1.position.set(-5, 0.7, 7);
    this.scene.add(mesh1);

    const mesh2 = new THREE.Mesh(geometry, materialB);
    mesh2.castShadow = true;
    mesh2.position.set(5, 0.7, 7);
    this.scene.add(mesh2);

    this.setPlayer1(Player.withModel(mesh1, "player1", 0xd93645));
    this.setPlayer2(Player.withModel(mesh2, "player2", 0x287bd1));
  }

  enablePhysics(physicsEngine) {
    this.physicsEngine = physicsEngine;
    this.physicsEngine.addScene(this.scene);
    this.exitDoorCollider = physicsEngine.world.createCollider(
      physicsEngine.RAPIER.ColliderDesc.cuboid(
        OUTDOOR_DOOR_WIDTH / 2, OUTDOOR_DOOR_HEIGHT / 2, OUTDOOR_DOOR_HEIGHT * 0.02,
      ),
    );
    this.#syncExitDoorCollider();

    this.player1.enablePhysics(this.physicsEngine);
    this.player2.enablePhysics(this.physicsEngine);

    this.controller = new PlayerController(this.physicsEngine);
    this.controller.acticateImpulsesToDynamicBodies(3);

    this.initInteractables();
  }

  #syncExitDoorCollider() {
    if (!this.exitDoorCollider) return;
    this.exitDoor.updateWorldMatrix(true, false);
    const center = new THREE.Vector3(OUTDOOR_DOOR_WIDTH / 2, OUTDOOR_DOOR_HEIGHT / 2, 0)
      .applyMatrix4(this.exitDoor.matrixWorld);
    const rotation = new THREE.Quaternion();
    this.exitDoor.getWorldQuaternion(rotation);
    this.exitDoorCollider.setTranslation(center);
    this.exitDoorCollider.setRotation(rotation);
    this.physicsEngine.world.propagateModifiedBodyPositionsToColliders();
    this.physicsEngine.world.updateSceneQueries();
  }

  animate(time, { delta, deltaTime = delta ?? 0 } = {}) {}
}

export default ClimateChamber;