import * as THREE from "three";
import Player from "../game/core/Player.js";
import PlayerController from "../game/core/PlayerController.js";
import BaseRoom from "./BaseRoom.js";
import { addOutdoorBackWall } from "./OutdoorBackWall.js";
import { addOutdoorForest } from "./OutdoorForest.js";
import UfoEscape from "./UfoEscape.js";
import { assetLoader } from "../game/core/AssetLoader.js";
import { logger } from "../website/Logger.js";

const ROOM_W = 36;
const TERRAIN_W = 160;
const BANK_D = 6;
const STREAM_D = 5;
const ROOM_D = 3 * BANK_D + 2 * STREAM_D;
const STREAM_Z = (BANK_D + STREAM_D) / 2;
const WALL_H = 5;
const BACK_Z = -ROOM_D / 2;
const PILE_Z = BACK_Z + 1.4;
const PILE_SPACING = 3.8;
const PILE_START_X = -12.0;
const WORKBENCH_X = -16.3;
const WORKBENCH_Z = BACK_Z + 1.2;

const RAFT_SIZE = 2.7;
const RAFT_CELL_STEP = 0.9;
const DOCK1_RAFT_POS = new THREE.Vector3(-16.3, 0.16, -6.55);
const DOCK1_END_RAFT_POS = new THREE.Vector3(16.3, 0.16, -4.8);
const DOCK2_START_RAFT_POS = new THREE.Vector3(16.3, 0.16, 4.4);
const ROLLER_LANE_X = 16.3;
const ROLLER_SLOT_Z = [-1.85, -1.11, -0.37, 0.37, 1.11, 1.85];
const MATERIAL_KEYS = ["planks", "foam", "straw", "metal"];

const MATERIAL_STATS = {
  foam: { buoyancy: 1.55, stability: 1.35, speed: 1.15, weight: 0.25 },
  planks: { buoyancy: 1.15, stability: 1.25, speed: 1.0, weight: 0.55 },
  straw: { buoyancy: 1.05, stability: 0.72, speed: 1.3, weight: 0.2 },
  metal: { buoyancy: 0.15, stability: 0.85, speed: 0.55, weight: 1.85 },
};

const ALL_GRID_CELLS = [];
for (let row = -1; row <= 1; row++) {
  for (let col = -1; col <= 1; col++) {
    ALL_GRID_CELLS.push({ row, col });
  }
}

const v = (x, y, z) => new THREE.Vector3(x, y, z);

class RiverCrossing extends BaseRoom {
  // Initializes room state, material/log carrying, workbench slots, artifact, raft, and builds the 3D scene
  constructor(canvasWidth, canvasHeight, timeLimitMinutes = -1) {
    super(canvasWidth, canvasHeight);
    this.streams = [];
    this.watermills = [];
    this.grassSurfaces = [];
    this.streamBlockers = { upper: null, lower: null };
    this.materialPiles = [];
    this.logEntries = [];
    this.logsGroup = null;
    this.rollerPreviews = null;

    this.heldMaterials = { player1: null, player2: null };
    this.heldLogs = { player1: null, player2: null };
    this.carriedMeshes = { player1: null, player2: null };
    this.workbenchState = { flotation: null, base: null };
    this.workbenchAssembly = null;

    this.portageState = {
      logsPlaced: 0,
      completed: false,
      rolling: false,
      progress: 0,
    };

    this.artifactState = {
      holder: null, // "player1" | "player2" | null
      onRaft: false,
      delivered: false,
      cell: null, // { row, col }
      originCellIndex: -1,
      currentCellIndex: -1,
      pedestalPos: v(ROOM_W / 4, 2.1, BACK_Z + 0.8),
    };

    this.raftState = {
      built: false,
      hasParts: false,
      phase: "unbuilt", // "unbuilt" | "docked" | "crossing" | "middle-island" | "portaging" | "south-bank"
      flotation: null,
      base: null,
      dockSlug: null,
      streamIndex: 0, // 0 = upper (River 1), 1 = lower (River 2)
      group: null,
      cellHighlights: null,
      wakeMeshes: [],
      pos: DOCK1_RAFT_POS.clone(),
      vel: new THREE.Vector3(),
      tilt: new THREE.Vector2(),
      sinkProgress: 0,
      boarded: {
        player1: null, // { row, col } | null
        player2: null,
      },
      stepCooldown: { player1: 0, player2: 0 },
    };

    this.keysDown = new Set();
    this.#bindInputListeners();

    this.waterElapsed = 0;
    this.elapsedTime = 0;
    this.roomStartTime = null;
    this.timedOut = false;
    this.completed = false;
    this.setTimeLimit(timeLimitMinutes);
    this.build();
  }

  // Tracks keyboard state for shifting boarded players across the 3x3 raft grid
  #bindInputListeners() {
    this._onKeyDown = (event) => this.keysDown.add(event.code);
    this._onKeyUp = (event) => this.keysDown.delete(event.code);
    this._onWindowBlur = () => this.keysDown.clear();
    if (typeof window !== "undefined") {
      window.addEventListener("keydown", this._onKeyDown);
      window.addEventListener("keyup", this._onKeyUp);
      window.addEventListener("blur", this._onWindowBlur);
    }
  }

  // Detaches window keyboard listeners when the room is destroyed or unloaded
  dispose() {
    if (typeof window !== "undefined") {
      if (this._onKeyDown) window.removeEventListener("keydown", this._onKeyDown);
      if (this._onKeyUp) window.removeEventListener("keyup", this._onKeyUp);
      if (this._onWindowBlur) window.removeEventListener("blur", this._onWindowBlur);
    }
    this.keysDown.clear();
    super.dispose?.();
  }

  // Configures the optional room time limit in minutes (-1 disables the timer)
  setTimeLimit(minutes) {
    this.roomTimeLimitMinutes = minutes;
    this.roomStartTime = null;
    if (minutes === -1 || minutes == null || !Number.isFinite(minutes)) {
      this.roomTimeLimitSec = Infinity;
    } else {
      this.roomTimeLimitSec = Math.max(0, minutes * 60);
    }
  }

  // Builds the camera, lighting, banks, streams, docks, props, and players synchronously
  build() {
    this.#setUpCameraAndLights();
    this.#buildTerrainAndRivers();
    this.#buildDocks();
    this.#buildChallengeObjects();

    const destination = this.scene.getObjectByName("third-island-jewel-pedestal");
    this.escapeSequence = new UfoEscape(this.camera, destination.position);
    this.scene.add(this.escapeSequence);

    addOutdoorForest(this.scene, ROOM_W, [
      -12.4, -11.25, -10.1,
      -1.4, 0, 1.4,
      10.1, 11.25, 12.4,
    ]);

    this.setUpPlayers();
    this.#loadTextures();
  }

  // Sets up the elevated overview camera and outdoor hemisphere + directional sunlight
  #setUpCameraAndLights() {
    this.camera.fov = 55;
    this.camera.far = 200;
    this.camera.position.set(0, 22, ROOM_D / 2 + 15);
    this.camera.lookAt(0, 0, -3);
    this.camera.zoom = 1.25;
    this.camera.updateProjectionMatrix();

    this.scene.add(new THREE.HemisphereLight(0xdceeff, 0x746044, 0.9));
    const sun = new THREE.DirectionalLight(0xffefd1, 2.6);
    sun.position.set(-8, 16, 4);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, {
      left: -26,
      right: 26,
      top: 26,
      bottom: -26,
      near: 0.5,
      far: 60,
    });
    sun.shadow.normalBias = 0.03;
    sun.shadow.bias = -0.0001;
    this.scene.add(sun);
  }

  // Builds the three solid grass banks, two animated water streams, and perimeter wall colliders
  #buildTerrainAndRivers() {
    const fallbackWaterTex = new THREE.DataTexture(new Uint8Array([32, 115, 140, 255]), 1, 1);
    fallbackWaterTex.colorSpace = THREE.SRGBColorSpace;
    fallbackWaterTex.wrapS = fallbackWaterTex.wrapT = THREE.RepeatWrapping;
    fallbackWaterTex.needsUpdate = true;

    const addBank = (z) => {
      const material = new THREE.MeshStandardMaterial({ color: 0x68845b, roughness: 0.95 });
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(TERRAIN_W, BANK_D), material);
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.set(0, 0, z);
      mesh.receiveShadow = true;
      mesh.userData.physics = { mass: 0, restitution: 0 };
      this.scene.add(mesh);
      this.grassSurfaces.push({ material, width: TERRAIN_W, depth: BANK_D, z });
      return mesh;
    };

    const waterTileWidth = 3;
    const waterFlowSpeed = 0.15 * waterTileWidth;
    const shadeWater = (material, flow, phase) => {
      material.onBeforeCompile = (shader) => {
        shader.uniforms.waterDistance = flow;
        shader.uniforms.waterPhase = { value: phase };
        shader.vertexShader = shader.vertexShader
          .replace("#include <common>", "#include <common>\nvarying vec2 vWaterPosition;")
          .replace("#include <begin_vertex>", "#include <begin_vertex>\nvWaterPosition = position.xy;");
        shader.fragmentShader = shader.fragmentShader
          .replace(
            "#include <common>",
            "#include <common>\nvarying vec2 vWaterPosition;\nuniform float waterDistance;\nuniform float waterPhase;",
          )
          .replace(
            "#include <map_fragment>",
            `vec2 flowPosition = vWaterPosition - vec2(waterDistance, 0.0);
             vec2 distortion = vec2(
               sin(3.2 * flowPosition.x + 1.7 * flowPosition.y + waterPhase),
               sin(6.1 * (flowPosition.x - 0.45 * waterDistance) - 4.3 * flowPosition.y - waterPhase)
             );
             vec3 caustics = texture2D(map, vMapUv + 0.036 * distortion).rgb;
             diffuseColor.rgb *= mix(vec3(0.012, 0.095, 0.115), caustics, 0.23);`,
          )
          .replace(
            "#include <opaque_fragment>",
            `vec3 waterView = normalize(vViewPosition);
             vec3 reflected = inverseTransformDirection(reflect(-waterView, normal), viewMatrix);
             float facing = clamp(dot(waterView, normal), 0.0, 1.0);
             float fresnel = 0.04 + 0.96 * pow(1.0 - facing, 5.0);
             float skyGlint = pow(max(dot(reflected, normalize(vec3(-0.2, 0.65, -1.0))), 0.0), 24.0);
             outgoingLight = mix(outgoingLight, vec3(0.30, 0.57, 0.73), fresnel);
             outgoingLight += vec3(0.37, 0.51, 0.56) * skyGlint * (0.25 + 2.0 * fresnel);
             #include <opaque_fragment>`,
          );
      };
    };

    const addStream = (z, direction, phase) => {
      const geometry = new THREE.PlaneGeometry(TERRAIN_W, STREAM_D, TERRAIN_W * 6, 30);
      geometry.attributes.position.setUsage(THREE.DynamicDrawUsage);
      geometry.attributes.normal.setUsage(THREE.DynamicDrawUsage);

      const material = new THREE.MeshStandardMaterial({
        map: fallbackWaterTex.clone(),
        roughness: 0.22,
      });
      const flow = { value: 0 };
      shadeWater(material, flow, phase);

      const mesh = new THREE.Mesh(geometry, material);
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.set(0, 0, z);
      mesh.receiveShadow = true;
      this.scene.add(mesh);
      this.streams.push({ mesh, z, direction, phase, flow, waterTileWidth, waterFlowSpeed });
    };

    addBank(-(BANK_D + STREAM_D));
    addBank(0);
    addBank(BANK_D + STREAM_D);
    addStream(-STREAM_Z, 1, 0);
    addStream(STREAM_Z, -1, 1.7);

    this.addStaticBoxCollider(ROOM_W, WALL_H, 0.3, v(0, WALL_H / 2, BACK_Z), 0, "back-wall-collider");
    this.addStaticBoxCollider(ROOM_W, WALL_H, 0.3, v(0, WALL_H / 2, ROOM_D / 2), 0, "front-wall-collider");
    this.addStaticBoxCollider(0.3, WALL_H, ROOM_D, v(-ROOM_W / 2, WALL_H / 2, 0), 0, "left-wall-collider");
    this.addStaticBoxCollider(0.3, WALL_H, ROOM_D, v(ROOM_W / 2, WALL_H / 2, 0), 0, "right-wall-collider");
  }

  // Creates an invisible sensor/hitbox mesh without userData.physics so registerInteractable owns its collider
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

  // Draws a crisp dark signboard texture with gold trim and centered bold text
  #createSignTexture(label, width = 768, height = 240, fontSize = 92) {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) {
      throw new Error("Unable to create a sign texture.");
    }

    context.fillStyle = "#182321";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.strokeStyle = "#d6b57a";
    context.lineWidth = 14;
    context.strokeRect(10, 10, canvas.width - 20, canvas.height - 20);

    context.font = `bold ${fontSize}px sans-serif`;
    context.fillStyle = "#f4f1ea";
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.fillText(label, canvas.width / 2, canvas.height / 2 + 4);

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    return { canvas, context, texture, width, height, fontSize };
  }

  // Builds a large, high-contrast timber-mounted signboard behind each north-bank material pile
  #createMaterialSign(label, x, z) {
    const { texture } = this.#createSignTexture(label);

    const timber = new THREE.MeshStandardMaterial({ color: 0x684329, roughness: 0.95 });
    const signGroup = new THREE.Group();
    signGroup.name = `${label.toLowerCase()}-sign`;
    signGroup.position.set(x, 0, z - 0.72);

    const post = new THREE.Mesh(new THREE.BoxGeometry(0.11, 1.38, 0.11), timber);
    post.position.y = 0.69;
    post.castShadow = true;
    signGroup.add(post);

    const board = new THREE.Group();
    board.position.set(0, 1.46, 0.04);
    board.rotation.x = -0.35;

    const backing = new THREE.Mesh(new THREE.BoxGeometry(2.65, 0.84, 0.07), timber);
    backing.castShadow = true;
    board.add(backing);

    const face = new THREE.Mesh(
      new THREE.PlaneGeometry(2.53, 0.74),
      new THREE.MeshBasicMaterial({ map: texture, toneMapped: false }),
    );
    face.position.z = 0.038;
    board.add(face);

    signGroup.add(board);
    this.scene.add(signGroup);
    return signGroup;
  }

  // Builds the four staggered wooden docks and registers walkable interaction sensors around each dock
  #buildDocks() {
    const woodPixels = new Uint8Array(128 * 128 * 4);
    for (let y = 0; y < 128; y++) {
      for (let x = 0; x < 128; x++) {
        const grain = Math.round(
          12 * Math.sin(y * 0.65 + 1.5 * Math.sin(x * 0.05)) +
          5 * Math.sin(y * 2.6 + x * 0.08),
        );
        woodPixels.set([145 + grain, 96 + grain, 52 + grain, 255], (y * 128 + x) * 4);
      }
    }

    const woodTexture = new THREE.DataTexture(woodPixels, 128, 128);
    woodTexture.colorSpace = THREE.SRGBColorSpace;
    woodTexture.wrapS = woodTexture.wrapT = THREE.RepeatWrapping;
    woodTexture.needsUpdate = true;
    const dockWood = new THREE.MeshStandardMaterial({ map: woodTexture, roughness: 0.9 });
    const slatGeometry = new THREE.BoxGeometry(2.4, 0.14, 0.2);
    const slatCount = 6;
    const slatSpacing = 0.23;
    const slatY = 0.4;
    const supportGeometry = new THREE.BoxGeometry(0.14, 0.16, 1.35);
    const legGeometry = new THREE.CylinderGeometry(0.11, 0.11, 0.8, 12);

    this.docks = {};

    for (const { mesh: stream, direction } of this.streams) {
      const streamZ = stream.position.z;
      const isUpper = streamZ < 0;

      for (const bank of [-1, 1]) {
        const dockX = bank * direction * (ROOM_W / 2 - slatGeometry.parameters.width / 2 - 0.5);
        const dockZ = streamZ + bank * (STREAM_D / 2 + 0.15);
        const slug = isUpper
          ? (bank === -1 ? "dock-river1-start" : "dock-river1-end")
          : (bank === -1 ? "dock-river2-start" : "dock-river2-end");

        const group = new THREE.Group();
        group.name = slug;
        group.position.set(dockX, 0, dockZ);
        group.userData.noPlayerCollision = true;

        const addPiece = (geometry, x, y, z) => {
          const mesh = new THREE.Mesh(geometry, dockWood);
          mesh.position.set(x, y, z);
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          group.add(mesh);
        };
        for (let i = 0; i < slatCount; i++) {
          addPiece(slatGeometry, 0, slatY, (i - (slatCount - 1) / 2) * slatSpacing);
        }
        for (const x of [-0.95, 0.95]) {
          addPiece(supportGeometry, x, 0.25, 0);
          for (const z of [-0.5, 0.5]) {
            addPiece(legGeometry, x, -0.07, z);
          }
        }
        this.scene.add(group);

        this.addStaticBoxCollider(2.4, 0.9, 1.35, v(dockX, 0.45, dockZ), 0, `${slug}-collider`);
        const sensor = this.#createHitbox(2.6, 1.6, 1.8, v(dockX, 0.8, dockZ + bank * 0.25), `${slug}-sensor`);
        this.registerInteractable(sensor, slug, true);

        this.docks[slug] = { slug, x: dockX, z: dockZ, bank, streamZ, group, sensor };
      }
    }
  }

  // Builds spaced material piles, two-zone workbench + previews, watermills, logs + roller track, and pedestals
  #buildChallengeObjects() {
    const wood = new THREE.MeshStandardMaterial({ color: 0xb47c43, roughness: 0.9 });
    const bark = new THREE.MeshStandardMaterial({ color: 0x684329, roughness: 1 });
    const foam = new THREE.MeshStandardMaterial({ color: 0xe7eee4, roughness: 0.95 });
    const straw = new THREE.MeshStandardMaterial({ color: 0xd8b454, roughness: 1 });
    const twine = new THREE.MeshStandardMaterial({ color: 0x7c5530, roughness: 1 });
    const metal = new THREE.MeshStandardMaterial({ color: 0x8997a3, metalness: 0.7, roughness: 0.35 });
    const stone = new THREE.MeshStandardMaterial({ color: 0x59636a, roughness: 0.9 });
    const ruby = new THREE.MeshStandardMaterial({
      color: 0xc50920,
      emissive: 0xff0715,
      emissiveIntensity: 1.6,
      metalness: 0.15,
      roughness: 0.2,
      flatShading: true,
    });

    this.raftMaterials = { planks: wood, foam, straw, metal, wood, bark, twine };

    const group = (name, x, z) => {
      const object = new THREE.Group();
      object.name = name;
      object.position.set(x, 0, z);
      this.scene.add(object);
      return object;
    };
    const mesh = (parent, geometry, material, x, y, z) => {
      const object = new THREE.Mesh(geometry, material);
      object.position.set(x, y, z);
      object.castShadow = true;
      object.receiveShadow = true;
      parent.add(object);
      return object;
    };
    const box = (parent, w, h, d, material, x, y, z) =>
      mesh(parent, new THREE.BoxGeometry(w, h, d), material, x, y, z);

    // Middle-island logs (6 scattered logs collected and placed into the east-side roller track)
    const logs = group("raft-material-logs", 0, 0);
    this.logsGroup = logs;
    const logConfigs = [
      [-11, -1, -0.5],
      [-7, 0.7, 0.6],
      [-3, -0.6, -0.3],
      [3, 0.9, 0.5],
      [7, -0.9, -0.7],
      [11, 0.7, 0.3],
    ];
    this.logEntries = logConfigs.map(([x, z, angle], index) => {
      const log = mesh(logs, new THREE.CylinderGeometry(0.16, 0.18, 1.7, 16), [bark, wood, wood], x, 0.18, z);
      log.name = `island-log-${index}`;
      log.rotation.set(Math.PI / 2, 0, angle);

      const sensor = this.#createHitbox(1.35, 1.4, 1.35, v(x, 0.7, z), `log-${index}-sensor`);
      this.registerInteractable(sensor, `log-${index}`, true);

      return {
        index,
        slug: `log-${index}`,
        mesh: log,
        sensor,
        homePos: v(x, 0.18, z),
        homeRot: new THREE.Euler(Math.PI / 2, 0, angle),
        state: "scattered", // "scattered" | "carried" | "placed"
        heldBy: null,
        slotIndex: -1,
      };
    });

    // East-side overland portage roller lane between River 1 landing dock and River 2 departure dock
    const rollerTrack = group("log-roller-track", ROLLER_LANE_X, 0);
    for (const sideX of [-0.95, 0.95]) {
      box(rollerTrack, 0.14, 0.08, 4.3, bark, sideX, 0.04, 0);
    }
    for (const slotZ of ROLLER_SLOT_Z) {
      const groove = new THREE.Mesh(
        new THREE.PlaneGeometry(1.72, 0.28),
        new THREE.MeshBasicMaterial({ color: 0x3b2c1d, transparent: true, opacity: 0.45, depthWrite: false }),
      );
      groove.rotation.x = -Math.PI / 2;
      groove.position.set(0, 0.015, slotZ);
      rollerTrack.add(groove);
    }

    const createRollerPreview = (colorHex) => {
      const preview = new THREE.Mesh(
        new THREE.CylinderGeometry(0.18, 0.18, 1.75, 14),
        new THREE.MeshBasicMaterial({ color: colorHex, transparent: true, opacity: 0.42, depthWrite: false }),
      );
      preview.rotation.z = Math.PI / 2;
      preview.position.set(ROLLER_LANE_X, 0.18, ROLLER_SLOT_Z[0]);
      preview.visible = false;
      this.scene.add(preview);
      return preview;
    };
    this.rollerPreviews = {
      player1: createRollerPreview(0xff4d5e),
      player2: createRollerPreview(0x4da6ff),
    };

    const rollerZone = this.#createHitbox(2.8, 1.6, 4.6, v(ROLLER_LANE_X, 0.8, 0), "log-roller-zone-sensor");
    this.registerInteractable(rollerZone, "log-roller-zone", true);

    // North-bank spaced material piles: Planks, Foam, Straw, Metal
    const pileX = (index) => PILE_START_X + index * PILE_SPACING;

    const planksX = pileX(0);
    const planks = group("raft-material-planks", planksX, PILE_Z);
    for (let layer = 0; layer < 3; layer++) {
      for (let i = 0; i < 4; i++) {
        box(planks, 0.45, 0.16, 2.8, wood, (i - 1.5) * 0.5 + (layer % 2) * 0.12, 0.08 + layer * 0.16, 0);
      }
    }

    const foamX = pileX(1);
    const foamBlocks = group("raft-material-foam", foamX, PILE_Z);
    for (let i = 0; i < 3; i++) {
      box(foamBlocks, 2.2, 0.35, 0.7, foam, 0, 0.175, (i - 1) * 0.8);
    }
    box(foamBlocks, 2.2, 0.35, 0.7, foam, 0, 0.525, 0);

    const strawX = pileX(2);
    const strawBundles = group("raft-material-straw", strawX, PILE_Z);
    const bundleGeo = new THREE.CylinderGeometry(0.24, 0.24, 2.3, 14);
    const bandGeo = new THREE.CylinderGeometry(0.25, 0.25, 0.08, 14);
    for (const [bx, by] of [[-0.45, 0.24], [0, 0.24], [0.45, 0.24], [-0.22, 0.64], [0.22, 0.64]]) {
      const bundle = mesh(strawBundles, bundleGeo, straw, bx, by, 0);
      bundle.rotation.x = Math.PI / 2;
      for (const zOffset of [-0.55, 0.55]) {
        const band = new THREE.Mesh(bandGeo, twine);
        band.position.y = zOffset;
        bundle.add(band);
      }
    }

    const metalX = pileX(3);
    const metalSheets = group("raft-material-metal", metalX, PILE_Z);
    for (let i = 0; i < 4; i++) {
      box(metalSheets, 2.2, 0.09, 2.6, metal, i * 0.08, 0.045 + i * 0.11, 0);
    }

    const supplyConfigs = [
      { key: "planks", label: "PLANKS", object: planks, x: planksX },
      { key: "foam", label: "FOAM", object: foamBlocks, x: foamX },
      { key: "straw", label: "STRAW", object: strawBundles, x: strawX },
      { key: "metal", label: "METAL", object: metalSheets, x: metalX },
    ];

    this.materialPiles = supplyConfigs.map((entry) => {
      entry.object.scale.setScalar(0.65);
      const sign = this.#createMaterialSign(entry.label, entry.x, PILE_Z);
      this.addStaticBoxCollider(1.4, 0.55, 1.5, v(entry.x, 0.275, PILE_Z), 0, `${entry.object.name}-collider`);
      const sensor = this.#createHitbox(1.9, 1.6, 1.9, v(entry.x, 0.8, PILE_Z), `material-${entry.key}-sensor`);
      this.registerInteractable(sensor, `material-${entry.key}`, true);
      return { ...entry, sign, sensor };
    });

    // North-west workbench with Left (Flotation) and Right (Base) interaction zones
    const workbench = group("raft-workbench", WORKBENCH_X, WORKBENCH_Z);
    for (let i = 0; i < 5; i++) {
      box(workbench, 3.4, 0.18, 0.3, wood, 0, 1.34, (i - 2) * 0.31);
    }
    for (const x of [-1.45, 1.45]) {
      for (const z of [-0.6, 0.6]) {
        box(workbench, 0.18, 1.25, 0.18, bark, x, 0.625, z);
      }
    }
    box(workbench, 3, 0.12, 1.2, wood, 0, 0.35, 0);
    box(workbench, 3.1, 0.18, 0.12, bark, 0, 0.85, -0.6);
    this.addStaticBoxCollider(3.4, 1.5, 1.5, v(WORKBENCH_X, 0.75, WORKBENCH_Z), 0, "workbench-collider");

    const flotationZone = this.#createHitbox(1.6, 1.6, 1.25, v(WORKBENCH_X - 0.9, 0.8, WORKBENCH_Z + 0.95), "workbench-flotation-sensor");
    const baseZone = this.#createHitbox(1.6, 1.6, 1.25, v(WORKBENCH_X + 0.9, 0.8, WORKBENCH_Z + 0.95), "workbench-base-sensor");
    this.registerInteractable(flotationZone, "workbench-flotation", true);
    this.registerInteractable(baseZone, "workbench-base", true);

    this.#buildWorkbenchAssembly(workbench);

    // Sixteen-paddle watermills spinning alongside the two opposite-flowing rivers
    const rimShape = new THREE.Shape();
    rimShape.absarc(0, 0, 2.04, 0, Math.PI * 2, false);
    const rimHole = new THREE.Path();
    rimHole.absarc(0, 0, 1.76, 0, Math.PI * 2, true);
    rimShape.holes.push(rimHole);
    const rimGeometry = new THREE.ExtrudeGeometry(rimShape, {
      depth: 0.16,
      bevelEnabled: false,
      curveSegments: 64,
    });

    for (const { mesh: stream, direction } of this.streams) {
      const mill = group(
        `watermill-${stream.position.z < 0 ? "upper" : "lower"}`,
        -(ROOM_W / 2 + 2.5) * direction,
        stream.position.z,
      );
      for (const z of [-(STREAM_D / 2 + 0.4), STREAM_D / 2 + 0.4]) {
        box(mill, 0.32, 2.6, 0.32, bark, 0, 1.15, z);
        box(mill, 1.5, 0.18, 0.45, wood, 0, 0.09, z);
      }
      const wheel = new THREE.Group();
      wheel.name = `${mill.name}-wheel`;
      wheel.position.y = 1.8;
      mill.add(wheel);
      for (const z of [-STREAM_D / 2, STREAM_D / 2]) {
        mesh(wheel, rimGeometry, bark, 0, 0, z - 0.08);
        for (let i = 0; i < 2; i++) {
          const spoke = box(wheel, 3.8, 0.18, 0.16, wood, 0, 0, z);
          spoke.rotation.z = (i * Math.PI) / 2;
        }
      }
      for (let i = 0; i < 16; i++) {
        const angle = (i * Math.PI) / 8;
        const paddle = box(
          wheel,
          0.16,
          0.65,
          STREAM_D + 0.16,
          wood,
          1.9 * Math.cos(angle),
          1.9 * Math.sin(angle),
          0,
        );
        paddle.rotation.z = angle + (direction * Math.PI) / 12;
      }
      const axle = mesh(mill, new THREE.CylinderGeometry(0.18, 0.18, STREAM_D + 1.4, 16), metal, 0, 1.8, 0);
      axle.rotation.x = Math.PI / 2;
      this.watermills.push({ wheel, direction });
    }

    // North-east source pedestal holding the glowing fragile ruby artifact
    const artifact = group("jewel-pedestal", ROOM_W / 4, BACK_Z + 0.8);
    box(artifact, 1.6, 0.18, 1.6, stone, 0, 0.09, 0);
    box(artifact, 1.15, 1.14, 1.15, stone, 0, 0.75, 0);
    box(artifact, 1.6, 0.18, 1.6, stone, 0, 1.41, 0);
    const jewel = mesh(artifact, new THREE.OctahedronGeometry(0.48), ruby, 0, 2.1, 0);
    jewel.name = "artifact-jewel";
    jewel.scale.y = 1.25;
    const glow = new THREE.PointLight(0xff1025, 10, 9, 2);
    glow.name = "jewel-red-glow";
    jewel.add(glow);
    this.addStaticBoxCollider(1.6, 2.4, 1.6, v(artifact.position.x, 1.2, artifact.position.z), 0, "jewel-pedestal-collider");
    const jewelSensor = this.#createHitbox(2.3, 1.6, 2.3, v(artifact.position.x, 0.8, artifact.position.z), "jewel-pedestal-sensor");
    this.registerInteractable(jewelSensor, "jewel-pedestal", true);

    const lamp = new THREE.Group();
    lamp.name = "pedestal-wall-lamp";
    lamp.position.set(0, 3.7, -0.65);
    artifact.add(lamp);
    box(lamp, 0.9, 1, 0.18, metal, 0, 0, 0);
    const lens = mesh(lamp, new THREE.SphereGeometry(0.3, 24, 16), ruby.clone(), 0, 0, 0.16);
    lens.scale.z = 0.5;
    const lampLight = new THREE.PointLight(0xff1025, 2, 5, 2);
    lampLight.name = "wall-lamp-red-light";
    lampLight.position.z = 0.4;
    lamp.add(lampLight);
    this.sourceGemLamp = { jewel, pedestal: artifact, lens, light: lampLight, lit: true };

    const wirePoints = [
      [0.58, 0.85, 0],
      [0.95, 0.85, 0],
      [0.95, 0.85, -0.7],
      [0.95, 3.7, -0.7],
      [0, 3.7, -0.7],
    ].map(([x, y, z]) => v(x, y, z));
    const wirePath = new THREE.CurvePath();
    for (let i = 1; i < wirePoints.length; i++) {
      wirePath.add(new THREE.LineCurve3(wirePoints[i - 1], wirePoints[i]));
    }
    const wire = mesh(
      artifact,
      new THREE.TubeGeometry(wirePath, 64, 0.04, 8, false),
      new THREE.MeshStandardMaterial({ color: 0x24262a, roughness: 0.8 }),
      0,
      0,
      0,
    );
    wire.name = "pedestal-wall-lamp-wire";

    // South-bank destination pedestal that triggers UfoEscape when the artifact is delivered
    const destination = group("third-island-jewel-pedestal", 0, BANK_D + STREAM_D);
    box(destination, 1.6, 0.18, 1.6, stone, 0, 0.09, 0);
    box(destination, 1.15, 1.14, 1.15, stone, 0, 0.75, 0);
    box(destination, 1.6, 0.18, 1.6, stone, 0, 1.41, 0);
    const indicatorMaterial = new THREE.MeshStandardMaterial({
      color: 0x53141a,
      emissive: 0xff1025,
      emissiveIntensity: 0,
      roughness: 0.25,
    });
    box(destination, 0.64, 0.56, 0.12, metal, 0, 0.85, 0.62);
    const indicator = mesh(destination, new THREE.SphereGeometry(0.2, 20, 12), indicatorMaterial, 0, 0.85, 0.74);
    indicator.name = "third-island-gem-indicator";
    indicator.scale.z = 0.5;
    const destinationLight = new THREE.PointLight(0xff1025, 0, 7, 2);
    destinationLight.name = "third-island-gem-light";
    destinationLight.position.set(0, 0.85, 0.9);
    destination.add(destinationLight);
    this.addStaticBoxCollider(1.6, 1.6, 1.6, v(destination.position.x, 0.8, destination.position.z), 0, "destination-pedestal-collider");
    const destinationSensor = this.#createHitbox(2.3, 1.6, 2.3, v(destination.position.x, 0.8, destination.position.z), "destination-pedestal-sensor");
    this.registerInteractable(destinationSensor, "destination-pedestal", true);
    this.destinationPedestal = { group: destination, indicator, light: destinationLight };
  }

  // Builds the tabletop miniature raft assembly and Red/Blue translucent previews on the workbench
  #buildWorkbenchAssembly(workbench) {
    const createPreviewBox = (width, height, depth, color, y) => {
      const mesh = new THREE.Mesh(
        new THREE.BoxGeometry(width, height, depth),
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.35, depthWrite: false }),
      );
      mesh.position.set(0, y, 0);
      mesh.visible = false;
      workbench.add(mesh);
      return mesh;
    };

    const flotationHolder = new THREE.Group();
    flotationHolder.position.set(0, 1.49, 0);
    workbench.add(flotationHolder);

    const baseHolder = new THREE.Group();
    baseHolder.position.set(0, 1.63, 0);
    workbench.add(baseHolder);

    const divider = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.04, 1.38), this.raftMaterials.bark);
    divider.position.set(0, 1.45, 0);
    workbench.add(divider);

    this.workbenchAssembly = {
      flotationHolder,
      baseHolder,
      previews: {
        player1: {
          flotation: createPreviewBox(2.05, 0.14, 1.15, 0xff4d5e, 1.49),
          base: createPreviewBox(2.15, 0.12, 1.22, 0xff4d5e, 1.63),
        },
        player2: {
          flotation: createPreviewBox(2.05, 0.14, 1.15, 0x4da6ff, 1.49),
          base: createPreviewBox(2.15, 0.12, 1.22, 0x4da6ff, 1.63),
        },
      },
    };
  }

  // Creates a distinct 3D mesh for a carried material swatch in front of a player's hands
  #createMaterialSwatch(materialKey) {
    const group = new THREE.Group();
    group.name = `carried-material-${materialKey}`;
    const mat = this.raftMaterials[materialKey];

    if (materialKey === "planks") {
      for (const x of [-0.14, 0, 0.14]) {
        const plank = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.08, 0.62), mat);
        plank.position.x = x;
        plank.castShadow = true;
        group.add(plank);
      }
    } else if (materialKey === "foam") {
      const block = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.18, 0.46), mat);
      block.castShadow = true;
      group.add(block);
    } else if (materialKey === "straw") {
      const bundle = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.6, 12), mat);
      bundle.rotation.z = Math.PI / 2;
      bundle.castShadow = true;
      group.add(bundle);
      for (const x of [-0.16, 0.16]) {
        const band = new THREE.Mesh(new THREE.CylinderGeometry(0.136, 0.136, 0.04, 12), this.raftMaterials.twine);
        band.rotation.z = Math.PI / 2;
        band.position.x = x;
        group.add(band);
      }
    } else if (materialKey === "metal") {
      const plate = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.05, 0.54), mat);
      plate.castShadow = true;
      group.add(plate);
    }

    return group;
  }

  // Attaches, swaps, or clears the visual material swatch held by a player
  #setPlayerHeldMaterial(playerName, materialKey) {
    const player = playerName === "player1" ? this.player1 : this.player2;
    if (!player) return;

    const existing = this.carriedMeshes[playerName];
    if (existing) {
      existing.parent?.remove(existing);
      this.carriedMeshes[playerName] = null;
    }

    this.heldMaterials[playerName] = materialKey;
    if (!materialKey) return;

    const swatch = this.#createMaterialSwatch(materialKey);
    swatch.position.set(0, 0.1, 0.52);
    player.mesh.add(swatch);
    this.carriedMeshes[playerName] = swatch;
  }

  // Returns true if a player has completely empty hands (no material, no log, and not carrying the artifact)
  #hasEmptyHands(playerName) {
    return (
      !this.heldMaterials[playerName] &&
      !this.heldLogs[playerName] &&
      this.artifactState.holder !== playerName
    );
  }

  // Picks up a scattered middle-island log into a player's hands
  #pickupIslandLog(playerName, logEntry) {
    const player = playerName === "player1" ? this.player1 : this.player2;
    if (!player || !logEntry || logEntry.state !== "scattered") return false;

    this.heldLogs[playerName] = logEntry;
    logEntry.state = "carried";
    logEntry.heldBy = playerName;
    logEntry.sensor.position.y = -20;
    logEntry.mesh.position.set(0, 0.16, 0.52);
    logEntry.mesh.rotation.set(0, 0, Math.PI / 2);
    player.mesh.add(logEntry.mesh);
    logger.logAction(`log_pickup_${logEntry.index}`, playerName);
    return true;
  }

  // Places a carried log into the next open slot of the east-side portage roller track
  #placeLogInRollerTrack(playerName) {
    const logEntry = this.heldLogs[playerName];
    if (!logEntry || !this.logsGroup) return false;

    const slotIndex = this.portageState.logsPlaced;
    if (slotIndex >= ROLLER_SLOT_Z.length) return false;

    const slotZ = ROLLER_SLOT_Z[slotIndex];
    this.heldLogs[playerName] = null;
    logEntry.state = "placed";
    logEntry.heldBy = null;
    logEntry.slotIndex = slotIndex;
    logEntry.sensor.position.y = -20;
    logEntry.mesh.position.set(ROLLER_LANE_X, 0.17, slotZ);
    logEntry.mesh.rotation.set(0, 0, Math.PI / 2);
    this.logsGroup.add(logEntry.mesh);

    this.portageState.logsPlaced += 1;
    logger.logAction(`log_place_roller_${this.portageState.logsPlaced}_of_6`, playerName);

    if (
      this.portageState.logsPlaced >= ROLLER_SLOT_Z.length &&
      !this.portageState.completed &&
      this.raftState.phase === "middle-island"
    ) {
      this.#startRaftPortage();
    }
    return true;
  }

  // Starts rolling the raft across the 6 placed logs from dock-river1-end to dock-river2-start
  #startRaftPortage() {
    if (this.portageState.completed || this.portageState.rolling) return;
    this.portageState.rolling = true;
    this.portageState.progress = 0;
    this.raftState.phase = "portaging";
    logger.logAction("raft_portage_started");

    for (const [offsetIndex, player] of [this.player1, this.player2].entries()) {
      if (!player) continue;
      if (player.mesh.position.x > 14.4 && Math.abs(player.mesh.position.z) < 3.4) {
        this.#teleportPlayer(player, 14.1, 0.7, offsetIndex === 0 ? -1.0 : 1.0);
      }
    }
  }

  // Updates the pulsing Red/Blue ghost log previews when a player carrying a log stands in log-roller-zone
  #updateRollerPreviews() {
    if (!this.rollerPreviews) return;
    const pulse = 0.28 + 0.14 * Math.sin(this.elapsedTime * 5);
    const nextSlot = this.portageState.logsPlaced;
    const hasOpenSlot = nextSlot < ROLLER_SLOT_Z.length;

    for (const [playerName, player] of [["player1", this.player1], ["player2", this.player2]]) {
      const preview = this.rollerPreviews[playerName];
      const show =
        hasOpenSlot &&
        Boolean(this.heldLogs[playerName]) &&
        Boolean(player && player.getInRange().includes("log-roller-zone"));
      preview.visible = show;
      if (show) {
        preview.position.set(ROLLER_LANE_X, 0.18, ROLLER_SLOT_Z[nextSlot]);
        preview.material.opacity = pulse;
      }
    }
  }

  // Animates the raft rolling south over the 6 logs from River 1 landing to River 2 departure dock
  #updateRaftPortage(dt) {
    if (!this.portageState.rolling || !this.raftState.group) return;

    this.portageState.progress = Math.min(1, this.portageState.progress + dt * 0.48);
    const t = this.portageState.progress;
    const eased = t * t * (3 - 2 * t);

    this.raftState.pos.lerpVectors(DOCK1_END_RAFT_POS, DOCK2_START_RAFT_POS, eased);
    this.raftState.pos.y = 0.34 + 0.02 * Math.sin(t * Math.PI * 10);
    this.raftState.group.position.copy(this.raftState.pos);

    for (const entry of this.logEntries) {
      if (entry.state === "placed") {
        entry.mesh.rotation.x += dt * 4.5;
      }
    }

    if (this.portageState.progress >= 1) {
      this.portageState.rolling = false;
      this.portageState.completed = true;
      this.raftState.phase = "docked";
      this.raftState.dockSlug = "dock-river2-start";
      this.raftState.streamIndex = 1;
      this.raftState.pos.copy(DOCK2_START_RAFT_POS);
      this.raftState.group.position.copy(DOCK2_START_RAFT_POS);
      logger.logAction("raft_portage_completed");
    }
  }

  // Attaches the ruby artifact to a player's hands
  #attachArtifactToPlayer(playerName) {
    const player = playerName === "player1" ? this.player1 : this.player2;
    const jewel = this.sourceGemLamp?.jewel;
    if (!player || !jewel) return;

    this.artifactState.holder = playerName;
    this.artifactState.onRaft = false;
    this.artifactState.cell = null;
    this.artifactState.originCellIndex = -1;
    this.artifactState.currentCellIndex = -1;
    jewel.scale.set(0.75, 0.95, 0.75);
    jewel.position.set(0, 0.18, 0.52);
    player.mesh.add(jewel);
  }

  // Returns the ruby artifact to its north-east stone pedestal
  #returnArtifactToPedestal() {
    const jewel = this.sourceGemLamp?.jewel;
    const pedestal = this.sourceGemLamp?.pedestal;
    if (!jewel || !pedestal) return;

    this.artifactState.holder = null;
    this.artifactState.onRaft = false;
    this.artifactState.delivered = false;
    this.artifactState.cell = null;
    this.artifactState.originCellIndex = -1;
    this.artifactState.currentCellIndex = -1;
    jewel.scale.set(1, 1.25, 1);
    jewel.position.set(0, 2.1, 0);
    pedestal.add(jewel);
  }

  // Locks or moves the ruby artifact onto a specific (row, col) cell of the 3x3 raft deck
  #placeArtifactOnRaft(cell, isInitialPlacement = false) {
    const jewel = this.sourceGemLamp?.jewel;
    const raftGroup = this.raftState.group;
    if (!jewel || !raftGroup) return;

    const cellIndex = ALL_GRID_CELLS.findIndex((c) => c.row === cell.row && c.col === cell.col);
    if (isInitialPlacement || this.artifactState.originCellIndex < 0) {
      this.artifactState.originCellIndex = cellIndex;
    }
    this.artifactState.currentCellIndex = cellIndex;
    this.artifactState.holder = null;
    this.artifactState.onRaft = true;
    this.artifactState.cell = { row: cell.row, col: cell.col };

    jewel.scale.set(0.85, 1.08, 0.85);
    jewel.position.set(cell.col * RAFT_CELL_STEP, 0.56, cell.row * RAFT_CELL_STEP);
    raftGroup.add(jewel);
  }

  // Places the ruby artifact onto the south-bank destination pedestal and triggers the UFO escape
  #deliverArtifactToDestination(playerName = "player1") {
    const jewel = this.sourceGemLamp?.jewel;
    const dest = this.destinationPedestal;
    if (!jewel || !dest) return false;

    this.artifactState.holder = null;
    this.artifactState.onRaft = false;
    this.artifactState.delivered = true;
    this.artifactState.cell = null;

    jewel.scale.set(1, 1.25, 1);
    jewel.position.set(0, 2.1, 0);
    dest.group.add(jewel);

    dest.indicator.material.color.setHex(0xc50920);
    dest.indicator.material.emissiveIntensity = 1.6;
    dest.light.intensity = 2.5;

    this.completed = true;
    logger.logAction("artifact_delivered", playerName);
    logger.logAction("room_solved");
    logger.endSession();
    this.startEscape();
    return true;
  }

  // Computes the next solo-player gem adjustment on the raft: move to next cell or pick up on full cycle
  #getNextSoloGemAction() {
    const currentIdx = this.artifactState.currentCellIndex;
    const originIdx = this.artifactState.originCellIndex;
    if (currentIdx < 0 || originIdx < 0) {
      return { type: "pickup", cell: this.artifactState.cell };
    }

    for (let step = 1; step <= ALL_GRID_CELLS.length; step++) {
      const candidateIdx = (currentIdx + step) % ALL_GRID_CELLS.length;
      if (candidateIdx === originIdx) {
        return { type: "pickup", cell: this.artifactState.cell };
      }
      const candidate = ALL_GRID_CELLS[candidateIdx];
      if (!this.#isRaftCellOccupied(candidate.row, candidate.col)) {
        return { type: "move", cell: candidate };
      }
    }

    return { type: "pickup", cell: this.artifactState.cell };
  }

  // Verifies the player is both inside the dock sensor and physically within the dock's active bounds
  #isPlayerAtDock(player, dockSlug) {
    if (!player || !dockSlug) return false;
    if (!player.getInRange().includes(dockSlug)) return false;
    const dock = this.docks?.[dockSlug];
    if (!dock) return false;
    const dx = Math.abs(player.mesh.position.x - dock.x);
    const dz = Math.abs(player.mesh.position.z - (dock.z + dock.bank * 0.25));
    return dx <= 1.35 && dz <= 0.95;
  }

  // Counts how many players are currently at the active dock ready to board (already boarded or empty-handed on dock)
  #getDockPresence(dockSlug) {
    const p1Ready = Boolean(
      this.raftState.boarded.player1 ||
      (this.#hasEmptyHands("player1") && this.#isPlayerAtDock(this.player1, dockSlug)),
    );
    const p2Ready = Boolean(
      this.raftState.boarded.player2 ||
      (this.#hasEmptyHands("player2") && this.#isPlayerAtDock(this.player2, dockSlug)),
    );
    return {
      p1Ready,
      p2Ready,
      count: (p1Ready ? 1 : 0) + (p2Ready ? 1 : 0),
    };
  }

  // Resolves which workbench slot ("flotation" | "base") a player is targeting using sensor overlap + X tie-breaker
  #getWorkbenchTarget(player) {
    if (!player) return null;
    const inRange = player.getInRange();
    const nearFlotation = inRange.includes("workbench-flotation");
    const nearBase = inRange.includes("workbench-base");
    if (!nearFlotation && !nearBase) return null;
    if (nearFlotation && !nearBase) return "flotation";
    if (nearBase && !nearFlotation) return "base";
    return player.mesh.position.x < WORKBENCH_X ? "flotation" : "base";
  }

  // Rebuilds the tabletop miniature layers on the workbench to match workbenchState
  #refreshWorkbenchMiniature() {
    if (!this.workbenchAssembly) return;
    const { flotationHolder, baseHolder } = this.workbenchAssembly;
    flotationHolder.clear();
    baseHolder.clear();

    const makeMiniLayer = (key, isBase) => {
      const mat = this.raftMaterials[key];
      const w = isBase ? 2.1 : 1.95;
      const d = isBase ? 1.18 : 1.1;
      if (key === "straw") {
        const layer = new THREE.Group();
        for (const z of [-0.32, 0, 0.32]) {
          const bundle = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, w, 12), mat);
          bundle.rotation.z = Math.PI / 2;
          bundle.position.z = z;
          bundle.castShadow = true;
          layer.add(bundle);
        }
        return layer;
      }
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, isBase ? 0.1 : 0.13, d), mat);
      mesh.castShadow = true;
      return mesh;
    };

    if (this.workbenchState.flotation) {
      flotationHolder.add(makeMiniLayer(this.workbenchState.flotation, false));
    }
    if (this.workbenchState.base) {
      baseHolder.add(makeMiniLayer(this.workbenchState.base, true));
    }
  }

  // Updates the pulsing translucent Red/Blue workbench placement & removal previews each frame
  #updateWorkbenchPreviews() {
    if (!this.workbenchAssembly) return;
    const pulse = 0.24 + 0.14 * Math.sin(this.elapsedTime * 5);
    const canModifyWorkbench =
      (this.raftState.phase === "unbuilt" || this.raftState.phase === "docked") &&
      this.raftState.streamIndex === 0;

    for (const [playerName, player] of [["player1", this.player1], ["player2", this.player2]]) {
      const target = canModifyWorkbench ? this.#getWorkbenchTarget(player) : null;
      const held = this.heldMaterials[playerName];
      const slotPreviews = this.workbenchAssembly.previews[playerName];

      for (const slot of ["flotation", "base"]) {
        const preview = slotPreviews[slot];
        const canPlaceOrSwap = target === slot && Boolean(held);
        const canRemove = target === slot && !held && !this.artifactState.holder && Boolean(this.workbenchState[slot]);
        preview.visible = canPlaceOrSwap || canRemove;
        if (preview.visible) {
          preview.material.opacity = canPlaceOrSwap ? pulse + 0.12 : pulse * 0.7;
        }
      }
    }
  }

  // Computes the raft's physical resting waterline height from installed material buoyancy vs. weight
  #getRaftDraftY() {
    const floatStats = MATERIAL_STATS[this.raftState.flotation] ?? MATERIAL_STATS.planks;
    const baseStats = MATERIAL_STATS[this.raftState.base] ?? MATERIAL_STATS.planks;
    const netBuoyancy = floatStats.buoyancy - baseStats.weight * 0.45;
    const draftOffset = THREE.MathUtils.clamp((netBuoyancy - 0.85) * 0.05, -0.08, 0.05);
    return DOCK1_RAFT_POS.y + draftOffset;
  }

  // Builds the 2.7 x 2.7 3D raft mesh with flotation underside, base deck, 3x3 grid lines, pads, and wake strips
  #buildRaftMesh(flotationKey, baseKey) {
    const raft = new THREE.Group();
    raft.name = "assembled-raft";

    const addPart = (geometry, material, x, y, z) => {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.position.set(x, y, z);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      raft.add(mesh);
      return mesh;
    };

    if (flotationKey) {
      const floatMat = this.raftMaterials[flotationKey];
      if (flotationKey === "foam") {
        for (const x of [-0.95, 0, 0.95]) {
          addPart(new THREE.BoxGeometry(0.66, 0.22, RAFT_SIZE), floatMat, x, -0.02, 0);
        }
      } else if (flotationKey === "planks") {
        for (const x of [-0.98, -0.33, 0.33, 0.98]) {
          const log = addPart(new THREE.CylinderGeometry(0.13, 0.13, RAFT_SIZE, 14), floatMat, x, -0.02, 0);
          log.rotation.x = Math.PI / 2;
        }
      } else if (flotationKey === "straw") {
        for (const x of [-0.96, -0.32, 0.32, 0.96]) {
          const bundle = addPart(new THREE.CylinderGeometry(0.15, 0.15, RAFT_SIZE, 14), floatMat, x, -0.02, 0);
          bundle.rotation.x = Math.PI / 2;
          for (const z of [-0.75, 0, 0.75]) {
            const band = addPart(
              new THREE.CylinderGeometry(0.156, 0.156, 0.06, 14),
              this.raftMaterials.twine,
              x,
              -0.02,
              z,
            );
            band.rotation.x = Math.PI / 2;
          }
        }
      } else if (flotationKey === "metal") {
        for (const x of [-0.92, 0.92]) {
          addPart(new THREE.BoxGeometry(0.62, 0.22, RAFT_SIZE), floatMat, x, -0.04, 0);
        }
      }
    }

    const cellHighlights = {};
    if (baseKey) {
      const baseMat = this.raftMaterials[baseKey];
      if (baseKey === "planks") {
        const plankCount = 7;
        const step = RAFT_SIZE / plankCount;
        for (let i = 0; i < plankCount; i++) {
          addPart(
            new THREE.BoxGeometry(RAFT_SIZE, 0.1, step * 0.88),
            baseMat,
            0,
            0.13,
            -RAFT_SIZE / 2 + step * (i + 0.5),
          );
        }
      } else if (baseKey === "straw") {
        const bundleCount = 7;
        const step = RAFT_SIZE / bundleCount;
        for (let i = 0; i < bundleCount; i++) {
          const reed = addPart(
            new THREE.CylinderGeometry(0.085, 0.085, RAFT_SIZE, 12),
            baseMat,
            0,
            0.13,
            -RAFT_SIZE / 2 + step * (i + 0.5),
          );
          reed.rotation.z = Math.PI / 2;
        }
      } else {
        addPart(new THREE.BoxGeometry(RAFT_SIZE, 0.1, RAFT_SIZE), baseMat, 0, 0.13, 0);
      }

      const lineMat = new THREE.MeshStandardMaterial({ color: 0x2e241b, roughness: 0.95 });
      for (const offset of [-RAFT_CELL_STEP / 2, RAFT_CELL_STEP / 2]) {
        addPart(new THREE.BoxGeometry(0.03, 0.015, RAFT_SIZE - 0.08), lineMat, offset, 0.188, 0);
        addPart(new THREE.BoxGeometry(RAFT_SIZE - 0.08, 0.015, 0.03), lineMat, 0, 0.188, offset);
      }

      for (const { row, col } of ALL_GRID_CELLS) {
        const pad = new THREE.Mesh(
          new THREE.PlaneGeometry(RAFT_CELL_STEP - 0.12, RAFT_CELL_STEP - 0.12),
          new THREE.MeshBasicMaterial({
            color: 0xffffff,
            transparent: true,
            opacity: 0.45,
            depthWrite: false,
          }),
        );
        pad.rotation.x = -Math.PI / 2;
        pad.position.set(col * RAFT_CELL_STEP, 0.195, row * RAFT_CELL_STEP);
        pad.visible = false;
        raft.add(pad);
        cellHighlights[`${row},${col}`] = pad;
      }
    }

    // Subtle whitewater wake strips trailing behind the raft during river crossings
    const wakeMeshes = [];
    for (const zOffset of [-0.95, 0, 0.95]) {
      const wake = new THREE.Mesh(
        new THREE.PlaneGeometry(0.95, 0.18),
        new THREE.MeshBasicMaterial({
          color: 0xdff5ff,
          transparent: true,
          opacity: 0.35,
          depthWrite: false,
        }),
      );
      wake.rotation.x = -Math.PI / 2;
      wake.position.set(-1.65, -0.05, zOffset);
      wake.visible = false;
      raft.add(wake);
      wakeMeshes.push(wake);
    }

    this.raftState.cellHighlights = cellHighlights;
    this.raftState.wakeMeshes = wakeMeshes;
    return raft;
  }

  // Updates the whitewater wake strips behind the raft while crossing a river
  #updateRaftWake() {
    const wakes = this.raftState.wakeMeshes;
    if (!wakes || wakes.length === 0) return;

    const isCrossing = this.raftState.phase === "crossing" && this.raftState.sinkProgress <= 0;
    const vx = this.raftState.vel.x;
    const trailDir = vx >= 0 ? -1 : 1;
    const speedRatio = THREE.MathUtils.clamp(Math.abs(vx) / 2.2, 0.3, 1.3);

    for (let i = 0; i < wakes.length; i++) {
      const wake = wakes[i];
      wake.visible = isCrossing;
      if (!isCrossing) continue;
      const pulse = 0.85 + 0.25 * Math.sin(this.waterElapsed * 7 + i * 2.1);
      wake.position.x = trailDir * (1.45 + 0.22 * pulse);
      wake.scale.x = speedRatio * pulse;
      wake.material.opacity = 0.28 * speedRatio;
    }
  }

  // Spawns, live-updates, or removes the raft at Dock 1 while preserving any artifact already placed aboard
  #syncRaftWithWorkbench(builderPlayerName = null) {
    if (this.raftState.phase !== "unbuilt" && this.raftState.dockSlug !== "dock-river1-start") {
      return;
    }

    const hadArtifactOnRaft = this.artifactState.onRaft;
    const savedCell = this.artifactState.cell ? { ...this.artifactState.cell } : null;
    const savedOriginIdx = this.artifactState.originCellIndex;
    const savedCurrentIdx = this.artifactState.currentCellIndex;

    const { flotation, base } = this.workbenchState;
    if (this.raftState.group) {
      this.scene.remove(this.raftState.group);
      this.raftState.group = null;
      this.raftState.cellHighlights = null;
      this.raftState.wakeMeshes = [];
    }

    if (!flotation && !base) {
      if (hadArtifactOnRaft) {
        this.#returnArtifactToPedestal();
      }
      this.raftState.built = false;
      this.raftState.hasParts = false;
      this.raftState.phase = "unbuilt";
      this.raftState.flotation = null;
      this.raftState.base = null;
      this.raftState.dockSlug = null;
      return;
    }

    this.raftState.flotation = flotation;
    this.raftState.base = base;

    const raftGroup = this.#buildRaftMesh(flotation, base);
    this.raftState.pos.set(DOCK1_RAFT_POS.x, this.#getRaftDraftY(), DOCK1_RAFT_POS.z);
    raftGroup.position.copy(this.raftState.pos);
    this.scene.add(raftGroup);

    this.raftState.hasParts = true;
    this.raftState.built = Boolean(flotation && base);
    this.raftState.phase = "docked";
    this.raftState.dockSlug = "dock-river1-start";
    this.raftState.streamIndex = 0;
    this.raftState.group = raftGroup;

    if (flotation && base) {
      logger.logAction(`raft_built_${flotation}_${base}`, builderPlayerName || "player1");
    }

    if (hadArtifactOnRaft && savedCell) {
      this.#placeArtifactOnRaft(savedCell, false);
      this.artifactState.originCellIndex = savedOriginIdx;
      this.artifactState.currentCellIndex = savedCurrentIdx;
    }
  }

  // Returns true if the given (row, col) cell on the 3x3 raft is occupied by the artifact or a boarded player
  #isRaftCellOccupied(row, col, ignorePlayerName = null) {
    if (
      this.artifactState.onRaft &&
      this.artifactState.cell &&
      this.artifactState.cell.row === row &&
      this.artifactState.cell.col === col
    ) {
      return true;
    }
    for (const pName of ["player1", "player2"]) {
      if (pName === ignorePlayerName) continue;
      const cell = this.raftState.boarded[pName];
      if (cell && cell.row === row && cell.col === col) {
        return true;
      }
    }
    return false;
  }

  // Finds the nearest unoccupied (row, col) cell on the 3x3 raft relative to a player's world position
  #findNearestFreeRaftCell(player) {
    if (!player || !this.raftState.group) return null;
    const raftPos = this.raftState.pos;
    const px = player.mesh.position.x;
    const pz = player.mesh.position.z;

    let bestCell = null;
    let bestDistSq = Infinity;
    for (const cell of ALL_GRID_CELLS) {
      if (this.#isRaftCellOccupied(cell.row, cell.col)) continue;
      const cx = raftPos.x + cell.col * RAFT_CELL_STEP;
      const cz = raftPos.z + cell.row * RAFT_CELL_STEP;
      const distSq = (px - cx) ** 2 + (pz - cz) ** 2;
      if (distSq < bestDistSq) {
        bestDistSq = distSq;
        bestCell = cell;
      }
    }
    return bestCell;
  }

  // Updates the 3x3 cell target highlight pads for docked cycling/boarding and south-bank gem pickup
  #updateRaftCellPreviews() {
    const highlights = this.raftState.cellHighlights;
    if (!highlights) return;
    for (const pad of Object.values(highlights)) {
      pad.visible = false;
    }

    if (!this.raftState.built || !this.raftState.dockSlug) return;
    const dockSlug = this.raftState.dockSlug;

    if (this.raftState.phase === "south-bank" && this.artifactState.onRaft && this.artifactState.cell) {
      for (const [playerName, player] of [["player1", this.player1], ["player2", this.player2]]) {
        if (player && this.#hasEmptyHands(playerName) && this.#isPlayerAtDock(player, dockSlug)) {
          const pad = highlights[`${this.artifactState.cell.row},${this.artifactState.cell.col}`];
          if (pad) {
            pad.material.color.setHex(0xffd24d);
            pad.visible = true;
          }
        }
      }
      return;
    }

    if (this.raftState.phase !== "docked") return;

    const { count: dockPlayerCount } = this.#getDockPresence(dockSlug);

    for (const [playerName, player, colorHex] of [
      ["player1", this.player1, 0xff4d5e],
      ["player2", this.player2, 0x4da6ff],
    ]) {
      if (!player || this.raftState.boarded[playerName]) continue;
      if (!this.#isPlayerAtDock(player, dockSlug)) continue;

      if (this.artifactState.holder === playerName) {
        const targetCell = this.#findNearestFreeRaftCell(player);
        const pad = targetCell && highlights[`${targetCell.row},${targetCell.col}`];
        if (pad) {
          pad.material.color.setHex(colorHex);
          pad.visible = true;
        }
        continue;
      }

      if (!this.artifactState.onRaft || !this.#hasEmptyHands(playerName)) continue;

      if (dockPlayerCount === 1) {
        const nextAction = this.#getNextSoloGemAction();
        const pad = nextAction.cell && highlights[`${nextAction.cell.row},${nextAction.cell.col}`];
        if (pad) {
          pad.material.color.setHex(nextAction.type === "pickup" ? 0xffd24d : colorHex);
          pad.visible = true;
        }
      } else if (dockPlayerCount >= 2) {
        const targetCell = this.#findNearestFreeRaftCell(player);
        const pad = targetCell && highlights[`${targetCell.row},${targetCell.col}`];
        if (pad) {
          pad.material.color.setHex(colorHex);
          pad.visible = true;
        }
      }
    }
  }

  // Places a player's physics body and visual mesh at an exact world coordinate
  #teleportPlayer(player, x, y, z) {
    if (!player) return;
    if (player.body) {
      player.body.setTranslation({ x, y, z }, true);
      player.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    }
    player.mesh.position.set(x, y, z);
  }

  // Boards a player onto an unoccupied 3x3 cell and auto-deploys the raft once both players are aboard
  #boardPlayerOntoRaft(playerName) {
    const player = playerName === "player1" ? this.player1 : this.player2;
    if (!player || this.raftState.boarded[playerName]) return false;

    const cell = this.#findNearestFreeRaftCell(player);
    if (!cell) return false;

    this.raftState.boarded[playerName] = { row: cell.row, col: cell.col };
    logger.logAction(
      `raft_board_${this.raftState.dockSlug}_r${cell.row}_c${cell.col}`,
      playerName,
    );
    this.#syncBoardedPlayerPositions();

    if (this.raftState.boarded.player1 && this.raftState.boarded.player2) {
      this.#deployRaftIntoStream();
    }
    return true;
  }

  // Disembarks a player from the raft onto the specified dock bank
  #disembarkPlayerToDock(playerName, dockSlug) {
    const player = playerName === "player1" ? this.player1 : this.player2;
    const dock = this.docks[dockSlug];
    if (!player || !dock) return;

    this.raftState.boarded[playerName] = null;
    const sideOffset = playerName === "player1" ? -0.65 : 0.65;
    const bankZ = dock.z + dock.bank * 1.15;
    this.#teleportPlayer(player, dock.x + sideOffset, 0.7, bankZ);
    logger.logAction(`raft_disembark_${dockSlug}`, playerName);
  }

  // Launches the raft into the active river stream when both players and the artifact are aboard
  #deployRaftIntoStream() {
    this.raftState.phase = "crossing";
    this.raftState.vel.set(0, 0, 0);
    this.raftState.tilt.set(0, 0);
    this.raftState.sinkProgress = 0;

    const riverNum = this.raftState.streamIndex === 0 ? 1 : 2;
    logger.logAction(
      `raft_launch_river${riverNum}_${this.raftState.flotation}_${this.raftState.base}`,
    );

    const isUpper = this.raftState.streamIndex === 0;
    const streamZ = isUpper ? -STREAM_Z : STREAM_Z;
    this.raftState.pos.z = streamZ - 0.55;

    const blocker = isUpper ? this.streamBlockers.upper : this.streamBlockers.lower;
    if (blocker) {
      blocker.setTranslation({ x: 0, y: -20, z: streamZ });
    }
  }

  // Restores a river stream blocker back to its active crossing-prevention position
  #restoreStreamBlocker(streamIndex) {
    const isUpper = streamIndex === 0;
    const blocker = isUpper ? this.streamBlockers.upper : this.streamBlockers.lower;
    if (blocker) {
      blocker.setTranslation({ x: 0, y: WALL_H / 2, z: isUpper ? -STREAM_Z : STREAM_Z });
    }
  }

  // Updates 3x3 cell shifting via WASD / Arrow keys and keeps boarded players locked to their raft cells
  #updateBoardedPlayers(dt) {
    const controls = {
      player1: { up: "KeyW", down: "KeyS", left: "KeyA", right: "KeyD" },
      player2: { up: "ArrowUp", down: "ArrowDown", left: "ArrowLeft", right: "ArrowRight" },
    };

    if (this.raftState.phase === "crossing") {
      for (const playerName of ["player1", "player2"]) {
        const cell = this.raftState.boarded[playerName];
        if (!cell) continue;

        this.raftState.stepCooldown[playerName] = Math.max(
          0,
          this.raftState.stepCooldown[playerName] - dt,
        );
        if (this.raftState.stepCooldown[playerName] > 0) continue;

        const map = controls[playerName];
        const dCol = (this.keysDown.has(map.right) ? 1 : 0) - (this.keysDown.has(map.left) ? 1 : 0);
        const dRow = (this.keysDown.has(map.down) ? 1 : 0) - (this.keysDown.has(map.up) ? 1 : 0);
        if (dCol === 0 && dRow === 0) continue;

        const targetCol = THREE.MathUtils.clamp(cell.col + dCol, -1, 1);
        const targetRow = THREE.MathUtils.clamp(cell.row + dRow, -1, 1);
        if (
          (targetCol !== cell.col || targetRow !== cell.row) &&
          !this.#isRaftCellOccupied(targetRow, targetCol, playerName)
        ) {
          cell.col = targetCol;
          cell.row = targetRow;
          this.raftState.stepCooldown[playerName] = 0.2;
          logger.logAction(`raft_shift_r${cell.row}_c${cell.col}`, playerName);
        }
      }
    }

    this.#syncBoardedPlayerPositions();
  }

  // Synchronizes boarded player meshes and Rapier bodies to their assigned cells on the raft
  #syncBoardedPlayerPositions() {
    if (!this.raftState.group) return;
    const raftPos = this.raftState.pos;

    for (const [playerName, player] of [["player1", this.player1], ["player2", this.player2]]) {
      const cell = this.raftState.boarded[playerName];
      if (!player || !cell) continue;

      const worldX = raftPos.x + cell.col * RAFT_CELL_STEP;
      const worldZ = raftPos.z + cell.row * RAFT_CELL_STEP;
      const worldY = raftPos.y + 0.72;
      this.#teleportPlayer(player, worldX, worldY, worldZ);
    }
  }

  // Computes net 4-way weight vector, material buoyancy/stability, river current, and dock arrival
  #updateRaftCrossing(dt) {
    const raftGroup = this.raftState.group;
    if (!raftGroup) return;

    const floatStats = MATERIAL_STATS[this.raftState.flotation] ?? MATERIAL_STATS.planks;
    const baseStats = MATERIAL_STATS[this.raftState.base] ?? MATERIAL_STATS.planks;
    const draftY = this.#getRaftDraftY();

    const netBuoyancy = floatStats.buoyancy - baseStats.weight * 0.45;
    if (netBuoyancy < 0.25) {
      this.raftState.sinkProgress += dt * 1.4;
      this.raftState.pos.y = draftY - this.raftState.sinkProgress * 0.95;
      raftGroup.position.copy(this.raftState.pos);
      this.#syncBoardedPlayerPositions();
      if (this.raftState.sinkProgress >= 1) {
        this.#resetFailedCrossing("low_buoyancy");
      }
      return;
    }

    let weightX = 0;
    let weightZ = 0;
    if (this.artifactState.onRaft && this.artifactState.cell) {
      weightX += this.artifactState.cell.col * 1.2;
      weightZ += this.artifactState.cell.row * 1.2;
    }
    for (const pName of ["player1", "player2"]) {
      const cell = this.raftState.boarded[pName];
      if (cell) {
        weightX += cell.col * 1.0;
        weightZ += cell.row * 1.0;
      }
    }

    const stability = (floatStats.stability + baseStats.stability) * 0.5;
    const tipMagnitude = Math.hypot(weightX, weightZ);
    if (tipMagnitude > stability * 2.55) {
      this.raftState.sinkProgress += dt * 1.6;
      this.raftState.pos.y = draftY - this.raftState.sinkProgress * 0.9;
      raftGroup.rotation.z = THREE.MathUtils.lerp(raftGroup.rotation.z, -Math.sign(weightX || 1) * 0.55, dt * 6);
      raftGroup.rotation.x = THREE.MathUtils.lerp(raftGroup.rotation.x, Math.sign(weightZ || 1) * 0.55, dt * 6);
      raftGroup.position.copy(this.raftState.pos);
      this.#syncBoardedPlayerPositions();
      if (this.raftState.sinkProgress >= 1) {
        this.#resetFailedCrossing("capsized");
      }
      return;
    }

    const targetTiltZ = (-weightX / 3.2) * 0.22;
    const targetTiltX = (weightZ / 3.2) * 0.22;
    this.raftState.tilt.x = THREE.MathUtils.lerp(this.raftState.tilt.x, targetTiltX, dt * 6);
    this.raftState.tilt.y = THREE.MathUtils.lerp(this.raftState.tilt.y, targetTiltZ, dt * 6);
    raftGroup.rotation.x = this.raftState.tilt.x;
    raftGroup.rotation.z = this.raftState.tilt.y;

    const stream = this.streams[this.raftState.streamIndex];
    const steerScale = ((floatStats.speed + baseStats.speed) * 0.5) * 1.55;
    const currentSpeed = stream.direction * 1.65;

    const targetVx = currentSpeed + weightX * steerScale;
    const targetVz = weightZ * steerScale;
    this.raftState.vel.x = THREE.MathUtils.lerp(this.raftState.vel.x, targetVx, dt * 3.5);
    this.raftState.vel.z = THREE.MathUtils.lerp(this.raftState.vel.z, targetVz, dt * 3.5);

    this.raftState.pos.x += this.raftState.vel.x * dt;
    this.raftState.pos.z += this.raftState.vel.z * dt;
    this.raftState.pos.y = draftY + 0.03 * Math.sin(this.waterElapsed * 2.6);

    const minStreamZ = stream.z - STREAM_D / 2 + RAFT_SIZE / 2 - 0.15;
    const maxStreamZ = stream.z + STREAM_D / 2 - RAFT_SIZE / 2 + 0.15;
    this.raftState.pos.z = THREE.MathUtils.clamp(this.raftState.pos.z, minStreamZ, maxStreamZ);

    raftGroup.position.copy(this.raftState.pos);
    this.#syncBoardedPlayerPositions();

    const endDockSlug = this.raftState.streamIndex === 0 ? "dock-river1-end" : "dock-river2-end";
    const endDock = this.docks[endDockSlug];
    if (
      endDock &&
      Math.abs(this.raftState.pos.x - endDock.x) <= 2.35 &&
      this.raftState.pos.z >= maxStreamZ - 0.35
    ) {
      this.#arriveAtDestinationDock(endDockSlug);
      return;
    }

    if (Math.abs(this.raftState.pos.x) > ROOM_W / 2 - 0.6) {
      this.#resetFailedCrossing("missed_dock");
    }
  }

  // Docks the raft flush against the far shore, disembarks players, and triggers portage if all 6 logs are ready
  #arriveAtDestinationDock(endDockSlug) {
    const endDock = this.docks[endDockSlug];
    if (!endDock || !this.raftState.group) return;

    logger.logAction(`raft_arrived_${endDockSlug}`);

    this.#restoreStreamBlocker(this.raftState.streamIndex);

    const draftY = this.#getRaftDraftY();
    this.raftState.phase = this.raftState.streamIndex === 0 ? "middle-island" : "south-bank";
    this.raftState.dockSlug = endDockSlug;
    this.raftState.vel.set(0, 0, 0);
    this.raftState.pos.set(endDock.x, draftY, endDock.z - 1.95);
    this.raftState.group.position.copy(this.raftState.pos);
    this.raftState.group.rotation.set(0, 0, 0);

    this.#disembarkPlayerToDock("player1", endDockSlug);
    this.#disembarkPlayerToDock("player2", endDockSlug);

    if (
      this.raftState.phase === "middle-island" &&
      this.portageState.logsPlaced >= ROLLER_SLOT_Z.length &&
      !this.portageState.completed
    ) {
      this.#startRaftPortage();
    }
  }

  // Resets the raft back to its departure dock and returns players safely after a capsize or miss
  #resetFailedCrossing(reason = "missed_dock") {
    const riverNum = this.raftState.streamIndex === 0 ? 1 : 2;
    logger.logAction(`raft_failed_river${riverNum}_${reason}`);

    this.#restoreStreamBlocker(this.raftState.streamIndex);

    const draftY = this.#getRaftDraftY();
    this.raftState.boarded.player1 = null;
    this.raftState.boarded.player2 = null;
    this.raftState.vel.set(0, 0, 0);
    this.raftState.tilt.set(0, 0);
    this.raftState.sinkProgress = 0;

    if (this.raftState.streamIndex === 0) {
      this.#returnArtifactToPedestal();
      this.raftState.phase = "docked";
      this.raftState.dockSlug = "dock-river1-start";
      this.raftState.pos.set(DOCK1_RAFT_POS.x, draftY, DOCK1_RAFT_POS.z);
      if (this.raftState.group) {
        this.raftState.group.position.copy(this.raftState.pos);
        this.raftState.group.rotation.set(0, 0, 0);
      }
      this.#teleportPlayer(this.player1, -5, 0.7, -10);
      this.#teleportPlayer(this.player2, 5, 0.7, -10);
    } else {
      this.#placeArtifactOnRaft({ row: 0, col: 0 }, true);
      this.raftState.phase = "docked";
      this.raftState.dockSlug = "dock-river2-start";
      this.raftState.pos.set(DOCK2_START_RAFT_POS.x, draftY, DOCK2_START_RAFT_POS.z);
      if (this.raftState.group) {
        this.raftState.group.position.copy(this.raftState.pos);
        this.raftState.group.rotation.set(0, 0, 0);
      }
      this.#teleportPlayer(this.player1, 15.6, 0.7, 1.5);
      this.#teleportPlayer(this.player2, 17.0, 0.7, 1.5);
    }
  }

  // Loads and tiles the grass, water, and solid stone back-wall textures asynchronously after scene build
  #loadTextures() {
    Promise.all([
      assetLoader.loadTexture("/textures/Grass.png"),
      assetLoader.loadTexture("/textures/Water.png"),
      assetLoader.loadTexture("/textures/Stonewall.png"),
    ])
      .then(([grassTexture, waterTexture, stoneTexture]) => {
        const tiledTexture = (baseTexture, width, height, tileWidth) => {
          const texture = baseTexture.clone();
          texture.colorSpace = THREE.SRGBColorSpace;
          texture.wrapS = texture.wrapT =
            baseTexture === grassTexture
              ? THREE.MirroredRepeatWrapping
              : THREE.RepeatWrapping;
          const tileHeight = (tileWidth * baseTexture.image.height) / baseTexture.image.width;
          texture.repeat.set(width / tileWidth, height / tileHeight);
          texture.needsUpdate = true;
          return texture;
        };

        for (const { material, width, depth, z } of this.grassSurfaces) {
          const texture = tiledTexture(grassTexture, width, depth, 3);
          const tileDepth = (3 * grassTexture.image.height) / grassTexture.image.width;
          texture.offset.y = (ROOM_D / 2 - z - depth / 2) / tileDepth;
          material.map = texture;
          material.color.set(0xffffff);
          material.needsUpdate = true;
        }

        for (const { mesh, z, waterTileWidth } of this.streams) {
          const texture = tiledTexture(waterTexture, TERRAIN_W, STREAM_D, waterTileWidth);
          const tileDepth = (waterTileWidth * waterTexture.image.height) / waterTexture.image.width;
          texture.offset.y = (ROOM_D / 2 - z - STREAM_D / 2) / tileDepth;
          mesh.material.map = texture;
          mesh.material.needsUpdate = true;
        }

        addOutdoorBackWall(this.scene, stoneTexture, tiledTexture, {
          roomWidth: ROOM_W,
          wallHeight: WALL_H,
          backZ: BACK_Z,
          hasDoorway: false,
          includeDoor: false,
        });

        const status = document.getElementById("scene-status");
        if (status) {
          status.hidden = true;
        }
      })
      .catch((error) => {
        console.error("Unable to load the outdoor room textures:", error);
        const status = document.getElementById("scene-status");
        if (status) {
          status.textContent =
            "Unable to load the outdoor room textures. Check Grass.png / Water.png / Stonewall.png.";
          status.hidden = false;
        }
      });
  }

  // Spawns Player 1 (Red) and Player 2 (Blue) at their north-bank starting positions
  setUpPlayers() {
    const geometry = new THREE.CapsuleGeometry(0.3, 1, 8, 8);
    const materialR = new THREE.MeshStandardMaterial({ color: 0xff0000 });
    const materialB = new THREE.MeshStandardMaterial({ color: 0x0000ff });

    const mesh1 = new THREE.Mesh(geometry, materialR);
    mesh1.castShadow = true;
    mesh1.position.set(-5, 0.7, -10);
    this.scene.add(mesh1);

    const mesh2 = new THREE.Mesh(geometry, materialB);
    mesh2.castShadow = true;
    mesh2.position.set(5, 0.7, -10);
    this.scene.add(mesh2);

    this.setPlayer1(Player.withModel(mesh1, "player1", 0xd93645));
    this.setPlayer2(Player.withModel(mesh2, "player2", 0x287bd1));
  }

  // Triggers the UFO escape cutscene when the artifact is delivered to the final pedestal
  startEscape() {
    if (!this.isActive) return false;
    return this.escapeSequence ? this.escapeSequence.start() : false;
  }

  // Syncs the north pedestal's wall lamp with whether the ruby jewel is still resting on it
  updateSourceGemLamp() {
    if (!this.sourceGemLamp) return;
    const lamp = this.sourceGemLamp;
    const lit = lamp.jewel.parent === lamp.pedestal;
    if (lit === lamp.lit) return;
    lamp.lit = lit;
    lamp.light.intensity = lit ? 2 : 0;
    lamp.lens.material.emissiveIntensity = lit ? 1.6 : 0;
    lamp.lens.material.color.setHex(lit ? 0xc50920 : 0x53141a);
  }

  // Creates toggleable Rapier colliders across both rivers so players must use the raft to cross
  #buildStreamBlockers() {
    const { RAPIER, world } = this.physicsEngine;
    const createBlocker = (streamZ) =>
      world.createCollider(
        RAPIER.ColliderDesc.cuboid(ROOM_W / 2, WALL_H / 2, STREAM_D / 2).setTranslation(0, WALL_H / 2, streamZ),
      );

    this.streamBlockers.upper = createBlocker(-STREAM_Z);
    this.streamBlockers.lower = createBlocker(STREAM_Z);
  }

  // Attaches Rapier physics, character controller, stream blockers, and queued interactable sensors
  enablePhysics(physicsEngine) {
    this.physicsEngine = physicsEngine;
    this.physicsEngine.addScene(this.scene);

    this.#buildStreamBlockers();

    this.player1.enablePhysics(this.physicsEngine);
    this.player2.enablePhysics(this.physicsEngine);

    this.controller = new PlayerController(this.physicsEngine);
    this.controller.acticateImpulsesToDynamicBodies(3);

    this.initInteractables();
  }

  // Checks the optional room time limit and returns players to the maze if time expires
  #updateRoomTimer(elapsedTime) {
    if (this.completed || this.timedOut || !Number.isFinite(this.roomTimeLimitSec)) {
      return null;
    }
    if (this.roomStartTime === null) {
      this.roomStartTime = elapsedTime;
      return null;
    }
    if (elapsedTime - this.roomStartTime >= this.roomTimeLimitSec) {
      this.timedOut = true;
      return { switchRoom: "maze" };
    }
    return null;
  }

  // Handles north-bank crafting, artifact pickup/delivery, raft gem cycling/boarding, and middle-island logs
  interact(playerName, actionType) {
    const isValidAction =
      (playerName === "player1" && actionType === 0) ||
      (playerName === "player2" && actionType === 1);
    if (!isValidAction) return null;

    const player = playerName === "player1" ? this.player1 : this.player2;
    if (!player) return null;
    const inRange = player.getInRange();

    // 0. If this player is already boarded on a docked raft, interacting disembarks them
    if (this.raftState.phase === "docked" && this.raftState.boarded[playerName]) {
      this.#disembarkPlayerToDock(playerName, this.raftState.dockSlug);
      return null;
    }
    if (this.raftState.boarded[playerName]) {
      return null;
    }

    // 1. South-bank destination pedestal: deliver ruby artifact and trigger UFO escape
    if (inRange.includes("destination-pedestal") && this.artifactState.holder === playerName) {
      this.#deliverArtifactToDestination(playerName);
      return null;
    }

    // 2. South-bank dock after River 2: pick up the ruby artifact off the raft
    if (
      this.raftState.phase === "south-bank" &&
      this.raftState.dockSlug &&
      this.#isPlayerAtDock(player, this.raftState.dockSlug) &&
      this.artifactState.onRaft &&
      this.#hasEmptyHands(playerName)
    ) {
      this.#attachArtifactToPlayer(playerName);
      logger.logAction("artifact_pickup_south_dock", playerName);
      return null;
    }

    // 3. Middle-island log collection and east-side roller track placement (logs cannot be dropped outside the roller zone)
    if (this.heldLogs[playerName]) {
      if (inRange.includes("log-roller-zone")) {
        this.#placeLogInRollerTrack(playerName);
      }
      return null;
    }

    if (this.#hasEmptyHands(playerName)) {
      for (const entry of this.logEntries) {
        if (entry.state === "scattered" && inRange.includes(entry.slug)) {
          this.#pickupIslandLog(playerName, entry);
          return null;
        }
      }
    }

    // 4. Source jewel pedestal: pick up artifact with empty hands, or return it if holding it
    if (inRange.includes("jewel-pedestal")) {
      if (this.artifactState.holder === playerName) {
        this.#returnArtifactToPedestal();
        logger.logAction("artifact_return_pedestal", playerName);
        return null;
      }
      if (
        !this.artifactState.holder &&
        !this.artifactState.onRaft &&
        !this.artifactState.delivered &&
        this.#hasEmptyHands(playerName)
      ) {
        this.#attachArtifactToPlayer(playerName);
        logger.logAction("artifact_pickup_pedestal", playerName);
        return null;
      }
    }

    // 5. Docked raft interaction (only while physically standing at the active dock):
    //    - Holding gem -> lock gem onto raft
    //    - Gem on raft + 1 ready player at dock -> cycle gem through 3x3 cells, then pick up
    //    - Gem on raft + 2 ready players at dock -> jump player on board
    if (
      this.raftState.phase === "docked" &&
      this.raftState.built &&
      this.raftState.dockSlug &&
      this.#isPlayerAtDock(player, this.raftState.dockSlug)
    ) {
      if (this.artifactState.holder === playerName) {
        const targetCell = this.#findNearestFreeRaftCell(player);
        if (targetCell) {
          this.#placeArtifactOnRaft(targetCell, true);
          logger.logAction(
            `artifact_place_raft_r${targetCell.row}_c${targetCell.col}`,
            playerName,
          );
        }
        return null;
      }

      if (this.artifactState.onRaft && this.#hasEmptyHands(playerName)) {
        const { count: dockPlayerCount } = this.#getDockPresence(this.raftState.dockSlug);
        if (dockPlayerCount === 1) {
          const nextAction = this.#getNextSoloGemAction();
          if (nextAction.type === "pickup") {
            this.#attachArtifactToPlayer(playerName);
            logger.logAction("artifact_pickup_raft", playerName);
          } else if (nextAction.cell) {
            this.#placeArtifactOnRaft(nextAction.cell, false);
            logger.logAction(
              `artifact_move_raft_r${nextAction.cell.row}_c${nextAction.cell.col}`,
              playerName,
            );
          }
        } else if (dockPlayerCount >= 2) {
          this.#boardPlayerOntoRaft(playerName);
        }
        return null;
      }
    }

    // 6. North-bank material piles (only when not holding the ruby artifact or a log)
    if (this.artifactState.holder !== playerName && !this.heldLogs[playerName]) {
      for (const key of MATERIAL_KEYS) {
        if (inRange.includes(`material-${key}`)) {
          const currentlyHeld = this.heldMaterials[playerName];
          if (currentlyHeld === key) {
            this.#setPlayerHeldMaterial(playerName, null);
            logger.logAction(`material_return_${key}`, playerName);
          } else if (currentlyHeld) {
            this.#setPlayerHeldMaterial(playerName, key);
            logger.logAction(`material_swap_${currentlyHeld}_to_${key}`, playerName);
          } else {
            this.#setPlayerHeldMaterial(playerName, key);
            logger.logAction(`material_pickup_${key}`, playerName);
          }
          return null;
        }
      }
    }

    // 7. Two-zone workbench (available while raft is on the north bank, even if the artifact is on the raft)
    const canModifyWorkbench =
      (this.raftState.phase === "unbuilt" || this.raftState.phase === "docked") &&
      this.raftState.streamIndex === 0;
    const wbTarget = canModifyWorkbench ? this.#getWorkbenchTarget(player) : null;
    if (wbTarget && this.artifactState.holder !== playerName && !this.heldLogs[playerName]) {
      const held = this.heldMaterials[playerName];
      const existing = this.workbenchState[wbTarget];

      if (held || existing) {
        this.workbenchState[wbTarget] = held ?? null;
        this.#setPlayerHeldMaterial(playerName, held ? null : existing);

        if (held && existing) {
          logger.logAction(`workbench_swap_${wbTarget}_${existing}_to_${held}`, playerName);
        } else if (held) {
          logger.logAction(`workbench_place_${wbTarget}_${held}`, playerName);
        } else if (existing) {
          logger.logAction(`workbench_remove_${wbTarget}_${existing}`, playerName);
        }

        this.#refreshWorkbenchMiniature();
        this.#syncRaftWithWorkbench(playerName);
        return null;
      }
    }

    return null;
  }

  // Updates room timer, previews, raft bobbing/crossing/portage, wake, boarded players, watermills, and waves
  animate(elapsedTime = 0, deltaTime = 0.016) {
    this.elapsedTime = elapsedTime;

    const timeoutSwitch = this.#updateRoomTimer(elapsedTime);
    if (timeoutSwitch) return timeoutSwitch;

    const dt = Math.min(Math.max(deltaTime, 0), 0.05);
    this.updateSourceGemLamp();
    this.#updateWorkbenchPreviews();
    this.#updateRollerPreviews();
    this.#updateRaftCellPreviews();
    this.escapeSequence?.update(dt);
    this.waterElapsed += dt;

    if (this.raftState.phase === "crossing") {
      this.#updateBoardedPlayers(dt);
      this.#updateRaftCrossing(dt);
    } else if (this.raftState.phase === "portaging") {
      this.#updateRaftPortage(dt);
    } else if (this.raftState.hasParts && this.raftState.group) {
      this.#updateBoardedPlayers(dt);
      this.raftState.pos.y = this.#getRaftDraftY() + 0.03 * Math.sin(this.waterElapsed * 2.6);
      this.raftState.group.position.copy(this.raftState.pos);
    }

    this.#updateRaftWake();

    for (const { wheel, direction } of this.watermills) {
      wheel.rotation.z = direction * this.waterElapsed * 0.6;
    }

    for (const { mesh, direction, phase, flow, waterTileWidth, waterFlowSpeed } of this.streams) {
      const distance = direction * waterFlowSpeed * this.waterElapsed;
      flow.value = distance;
      if (mesh.material.map) {
        mesh.material.map.offset.x = (-distance / waterTileWidth) % 1;
      }

      const { position, uv } = mesh.geometry.attributes;
      for (let i = 0; i < position.count; i++) {
        const x = position.getX(i);
        const y = position.getY(i);
        const across = uv.getY(i);
        const bankFade = 4 * across * (1 - across);
        const swell = Math.sin(3.2 * (x - distance) + 1.7 * y + phase);
        const ripple = Math.sin(6.1 * (x - 1.45 * distance) - 4.3 * y - phase);
        position.setZ(i, bankFade * bankFade * (0.072 * swell + 0.024 * ripple));
      }
      position.needsUpdate = true;
      mesh.geometry.computeVertexNormals();
    }

    return null;
  }
}

export default RiverCrossing;