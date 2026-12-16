import * as THREE from "three";
import Player from "../game/core/Player.js";
import PlayerController from "../game/core/PlayerController.js";
import BaseRoom from "./BaseRoom.js";
import { addOutdoorBackWall } from "./OutdoorBackWall.js";
import { addOutdoorForest } from "./OutdoorForest.js";
import UfoEscape from "./UfoEscape.js";
import { assetLoader } from "../game/core/AssetLoader.js";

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

const v = (x, y, z) => new THREE.Vector3(x, y, z);

class RiverCrossing extends BaseRoom {
  // Initializes room state, water animation tracking, room timer, and builds the 3D scene
  constructor(canvasWidth, canvasHeight, timeLimitMinutes = -1) {
    super(canvasWidth, canvasHeight);
    this.streams = [];
    this.watermills = [];
    this.grassSurfaces = [];
    this.streamBlockers = { upper: null, lower: null };
    this.materialPiles = [];
    this.logEntries = [];
    this.waterElapsed = 0;
    this.elapsedTime = 0;
    this.roomStartTime = null;
    this.timedOut = false;
    this.completed = false;
    this.setTimeLimit(timeLimitMinutes);
    this.build();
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
          .replace(
            "#include <common>",
            "#include <common>\nvarying vec2 vWaterPosition;",
          )
          .replace(
            "#include <begin_vertex>",
            `#include <begin_vertex>
             vWaterPosition = position.xy;`,
          );
        shader.fragmentShader = shader.fragmentShader
          .replace(
            "#include <common>",
            `#include <common>
             varying vec2 vWaterPosition;
             uniform float waterDistance;
             uniform float waterPhase;`,
          )
          .replace(
            "#include <map_fragment>",
            `vec2 flowPosition = vWaterPosition - vec2(waterDistance, 0.0);
             vec2 distortion = vec2(
               sin(3.2 * flowPosition.x + 1.7 * flowPosition.y + waterPhase),
               sin(6.1 * (flowPosition.x - 0.45 * waterDistance)
                 - 4.3 * flowPosition.y - waterPhase)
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
      this.streams.push({
        mesh,
        z,
        direction,
        phase,
        flow,
        waterTileWidth,
        waterFlowSpeed,
      });
    };

    addBank(-(BANK_D + STREAM_D));
    addBank(0);
    addBank(BANK_D + STREAM_D);
    addStream(-STREAM_Z, 1, 0);
    addStream(STREAM_Z, -1, 1.7);

    // Arena perimeter boundary colliders (back wall at BACK_Z, front, left, and right edges)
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

  // Builds a large, high-contrast timber-mounted signboard behind each north-bank material pile
  #createMaterialSign(label, x, z) {
    const canvas = document.createElement("canvas");
    canvas.width = 768;
    canvas.height = 240;
    const context = canvas.getContext("2d");
    if (!context) {
      throw new Error("Unable to create a material sign texture.");
    }

    context.fillStyle = "#182321";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.strokeStyle = "#d6b57a";
    context.lineWidth = 14;
    context.strokeRect(10, 10, canvas.width - 20, canvas.height - 20);

    context.font = "bold 92px sans-serif";
    context.fillStyle = "#f4f1ea";
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.fillText(label, canvas.width / 2, canvas.height / 2 + 4);

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;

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
        woodPixels.set(
          [145 + grain, 96 + grain, 52 + grain, 255],
          (y * 128 + x) * 4,
        );
      }
    }

    const woodTexture = new THREE.DataTexture(woodPixels, 128, 128);
    woodTexture.colorSpace = THREE.SRGBColorSpace;
    woodTexture.wrapS = woodTexture.wrapT = THREE.RepeatWrapping;
    woodTexture.needsUpdate = true;
    const dockWood = new THREE.MeshStandardMaterial({
      map: woodTexture,
      roughness: 0.9,
    });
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
        const dockX = bank * direction *
          (ROOM_W / 2 - slatGeometry.parameters.width / 2 - 0.5);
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

        this.addStaticBoxCollider(
          2.4,
          0.9,
          1.35,
          v(dockX, 0.45, dockZ),
          0,
          `${slug}-collider`,
        );

        const sensor = this.#createHitbox(
          3.0,
          1.6,
          2.2,
          v(dockX, 0.8, dockZ + bank * 0.35),
          `${slug}-sensor`,
        );
        this.registerInteractable(sensor, slug, true);

        this.docks[slug] = { slug, x: dockX, z: dockZ, bank, streamZ, group, sensor };
      }
    }
  }

  // Builds spaced material piles with large signs, two-zone workbench, watermills, logs, and pedestals
  #buildChallengeObjects() {
    const wood = new THREE.MeshStandardMaterial({ color: 0xb47c43, roughness: 0.9 });
    const bark = new THREE.MeshStandardMaterial({ color: 0x684329, roughness: 1 });
    const foam = new THREE.MeshStandardMaterial({ color: 0xe7eee4, roughness: 0.95 });
    const straw = new THREE.MeshStandardMaterial({ color: 0xd8b454, roughness: 1 });
    const twine = new THREE.MeshStandardMaterial({ color: 0x7c5530, roughness: 1 });
    const metal = new THREE.MeshStandardMaterial({
      color: 0x8997a3, metalness: 0.7, roughness: 0.35,
    });
    const stone = new THREE.MeshStandardMaterial({ color: 0x59636a, roughness: 0.9 });
    const ruby = new THREE.MeshStandardMaterial({
      color: 0xc50920, emissive: 0xff0715, emissiveIntensity: 1.6,
      metalness: 0.15, roughness: 0.2, flatShading: true,
    });

    this.raftMaterials = {
      planks: wood,
      foam,
      straw,
      metal,
      wood,
      bark,
    };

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
    const logConfigs = [
      [-11, -1, -0.5],
      [-7, 0.7, 0.6],
      [-3, -0.6, -0.3],
      [3, 0.9, 0.5],
      [7, -0.9, -0.7],
      [11, 0.7, 0.3],
    ];
    this.logEntries = logConfigs.map(([x, z, angle], index) => {
      const log = mesh(
        logs,
        new THREE.CylinderGeometry(0.16, 0.18, 1.7, 16),
        [bark, wood, wood],
        x,
        0.18,
        z,
      );
      log.name = `island-log-${index}`;
      log.rotation.set(Math.PI / 2, 0, angle);

      const sensor = this.#createHitbox(1.3, 1.4, 1.3, v(x, 0.7, z), `log-${index}-sensor`);
      this.registerInteractable(sensor, `log-${index}`, true);

      return {
        index,
        slug: `log-${index}`,
        mesh: log,
        sensor,
        homePos: v(x, 0.18, z),
        homeRot: new THREE.Euler(Math.PI / 2, 0, angle),
        state: "scattered",
        heldBy: null,
      };
    });

    // Walkable roller track sensor between River 1 landing dock (z = -2.85) and River 2 departure dock (z = +2.85)
    const rollerZone = this.#createHitbox(2.6, 1.6, 4.4, v(16.3, 0.8, 0), "log-roller-zone-sensor");
    this.registerInteractable(rollerZone, "log-roller-zone", true);

    // North-bank spaced material piles: Planks, Foam, Straw, Metal
    const pileX = (index) => PILE_START_X + index * PILE_SPACING;

    const planksX = pileX(0);
    const planks = group("raft-material-planks", planksX, PILE_Z);
    for (let layer = 0; layer < 3; layer++) {
      for (let i = 0; i < 4; i++) {
        box(
          planks,
          0.45,
          0.16,
          2.8,
          wood,
          (i - 1.5) * 0.5 + (layer % 2) * 0.12,
          0.08 + layer * 0.16,
          0,
        );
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
      this.addStaticBoxCollider(
        1.4,
        0.55,
        1.5,
        v(entry.x, 0.275, PILE_Z),
        0,
        `${entry.object.name}-collider`,
      );
      const sensor = this.#createHitbox(
        1.9,
        1.6,
        1.9,
        v(entry.x, 0.8, PILE_Z),
        `material-${entry.key}-sensor`,
      );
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

    const flotationZone = this.#createHitbox(
      1.6,
      1.6,
      1.25,
      v(WORKBENCH_X - 0.9, 0.8, WORKBENCH_Z + 0.95),
      "workbench-flotation-sensor",
    );
    const baseZone = this.#createHitbox(
      1.6,
      1.6,
      1.25,
      v(WORKBENCH_X + 0.9, 0.8, WORKBENCH_Z + 0.95),
      "workbench-base-sensor",
    );
    this.registerInteractable(flotationZone, "workbench-flotation", true);
    this.registerInteractable(baseZone, "workbench-base", true);

    // Sixteen-paddle watermills spinning alongside the two opposite-flowing rivers
    const rimShape = new THREE.Shape();
    rimShape.absarc(0, 0, 2.04, 0, Math.PI * 2, false);
    const rimHole = new THREE.Path();
    rimHole.absarc(0, 0, 1.76, 0, Math.PI * 2, true);
    rimShape.holes.push(rimHole);
    const rimGeometry = new THREE.ExtrudeGeometry(rimShape, {
      depth: 0.16, bevelEnabled: false, curveSegments: 64,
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
          spoke.rotation.z = i * Math.PI / 2;
        }
      }
      for (let i = 0; i < 16; i++) {
        const angle = i * Math.PI / 8;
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
        paddle.rotation.z = angle + direction * Math.PI / 12;
      }
      const axle = mesh(
        mill,
        new THREE.CylinderGeometry(0.18, 0.18, STREAM_D + 1.4, 16),
        metal,
        0,
        1.8,
        0,
      );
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
    this.addStaticBoxCollider(
      1.6,
      2.4,
      1.6,
      v(artifact.position.x, 1.2, artifact.position.z),
      0,
      "jewel-pedestal-collider",
    );
    const jewelSensor = this.#createHitbox(
      2.3,
      1.6,
      2.3,
      v(artifact.position.x, 0.8, artifact.position.z),
      "jewel-pedestal-sensor",
    );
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
      [0.58, 0.85, 0], [0.95, 0.85, 0], [0.95, 0.85, -0.7],
      [0.95, 3.7, -0.7], [0, 3.7, -0.7],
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
      color: 0x53141a, emissive: 0xff1025, emissiveIntensity: 0,
      roughness: 0.25,
    });
    box(destination, 0.64, 0.56, 0.12, metal, 0, 0.85, 0.62);
    const indicator = mesh(
      destination,
      new THREE.SphereGeometry(0.2, 20, 12),
      indicatorMaterial,
      0,
      0.85,
      0.74,
    );
    indicator.name = "third-island-gem-indicator";
    indicator.scale.z = 0.5;
    const destinationLight = new THREE.PointLight(0xff1025, 0, 7, 2);
    destinationLight.name = "third-island-gem-light";
    destinationLight.position.set(0, 0.85, 0.9);
    destination.add(destinationLight);
    this.addStaticBoxCollider(
      1.6,
      1.6,
      1.6,
      v(destination.position.x, 0.8, destination.position.z),
      0,
      "destination-pedestal-collider",
    );
    const destinationSensor = this.#createHitbox(
      2.3,
      1.6,
      2.3,
      v(destination.position.x, 0.8, destination.position.z),
      "destination-pedestal-sensor",
    );
    this.registerInteractable(destinationSensor, "destination-pedestal", true);
    this.destinationPedestal = { group: destination, indicator, light: destinationLight };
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
          const tileHeight =
            (tileWidth * baseTexture.image.height) / baseTexture.image.width;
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
          const tileDepth =
            (waterTileWidth * waterTexture.image.height) / waterTexture.image.width;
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
        RAPIER.ColliderDesc.cuboid(ROOM_W / 2, WALL_H / 2, STREAM_D / 2)
          .setTranslation(0, WALL_H / 2, streamZ),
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

  // Handles player interaction inputs (wired up in subsequent commits)
  interact(playerName, actionType) {
    const isValidAction =
      (playerName === "player1" && actionType === 0) ||
      (playerName === "player2" && actionType === 1);
    if (!isValidAction) return null;

    return null;
  }

  // Updates room timer, source gem lamp, UFO escape cutscene, watermills, and river shader waves
  animate(elapsedTime = 0, deltaTime = 0.016) {
    this.elapsedTime = elapsedTime;

    const timeoutSwitch = this.#updateRoomTimer(elapsedTime);
    if (timeoutSwitch) return timeoutSwitch;

    const dt = Math.min(Math.max(deltaTime, 0), 0.05);
    this.updateSourceGemLamp();
    this.escapeSequence?.update(dt);
    this.waterElapsed += dt;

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
        const ripple = Math.sin(
          6.1 * (x - 1.45 * distance) - 4.3 * y - phase,
        );
        position.setZ(
          i,
          bankFade * bankFade * (0.072 * swell + 0.024 * ripple),
        );
      }
      position.needsUpdate = true;
      mesh.geometry.computeVertexNormals();
    }

    return null;
  }
}

export default RiverCrossing;