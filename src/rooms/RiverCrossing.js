import * as THREE from "three";
import Player from '../game/core/Player';
import PlayerController from '../game/core/PlayerController';
import BaseRoom from "./BaseRoom.js";
import { addOutdoorBackWall } from "./OutdoorBackWall.js";
import { addOutdoorForest } from "./OutdoorForest.js";
import UfoEscape from "./UfoEscape.js";
import { assetLoader } from "../game/core/AssetLoader.js";
import RiverMaterials from "./RiverMaterials.js";
import RaftPuzzle from "./RaftPuzzle.js";

const ROOM_W = 36;
const TERRAIN_W = 160;
const BANK_D = 6;
const STREAM_D = 5;
const ROOM_D = 3 * BANK_D + 2 * STREAM_D;
const STREAM_Z = (BANK_D + STREAM_D) / 2;
const WALL_H = 5;
const BACK_Z = -ROOM_D / 2;

class RiverCrossing extends BaseRoom {
  constructor(canvasWidth, canvasHeight) {
    super(canvasWidth, canvasHeight);
    this.streams = [];
    this.watermills = [];
    this.waterClock = new THREE.Clock();
    this.materials = new RiverMaterials(this.scene, [
      document.getElementById("player1-material-prompt"),
      document.getElementById("player2-material-prompt"),
    ]);
    this.build();
  }

  build() {
    this.camera.fov = 55;
    this.camera.far = 200;
    this.camera.position.set(0, 22, ROOM_D / 2 + 15);
    this.camera.lookAt(0, 0, -3);
    this.camera.zoom = 1.25;
    this.camera.updateProjectionMatrix();

    this.setUpPlayers();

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

    this.#buildTexturedScene().catch((error) => {
      console.error("Unable to load the outdoor room:", error);
      const status = document.getElementById("scene-status");
      if (status) {
        status.textContent =
          "Unable to load the outdoor room. Check the Three.js connection and Grass.png / Water.png / Stonewall.png files.";
      }
    });
  }

  async #buildTexturedScene() {
    const [grassTexture, waterTexture, stoneTexture] = await Promise.all([
      assetLoader.loadTexture("/textures/Grass.png"),
      assetLoader.loadTexture("/textures/Water.png"),
      assetLoader.loadTexture("/textures/Stonewall.png"),
    ]);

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

    const surface = (
      baseTexture,
      depth,
      z,
      tileWidth,
      roughness,
      geometry = new THREE.PlaneGeometry(TERRAIN_W, depth),
    ) => {
      const texture = tiledTexture(baseTexture, TERRAIN_W, depth, tileWidth);
      const tileDepth =
        (tileWidth * baseTexture.image.height) / baseTexture.image.width;
      texture.offset.y = (ROOM_D / 2 - z - depth / 2) / tileDepth;
      const mesh = new THREE.Mesh(
        geometry,
        new THREE.MeshStandardMaterial({ map: texture, roughness }),
      );
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.set(0, 0, z);
      mesh.receiveShadow = true;
      this.scene.add(mesh);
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

    const stream = (z, direction, phase) => {
      const geometry = new THREE.PlaneGeometry(TERRAIN_W, STREAM_D, TERRAIN_W * 6, 30);
      const positions = geometry.attributes.position;
      positions.setUsage(THREE.DynamicDrawUsage);
      geometry.attributes.normal.setUsage(THREE.DynamicDrawUsage);
      const mesh = surface(
        waterTexture,
        STREAM_D,
        z,
        waterTileWidth,
        0.22,
        geometry,
      );
      const flow = { value: 0 };
      shadeWater(mesh.material, flow, phase);
      this.streams.push({ mesh, direction, phase, flow, waterTileWidth, waterFlowSpeed });
    };

    surface(grassTexture, BANK_D, -(BANK_D + STREAM_D), 3, 0.95);
    surface(grassTexture, BANK_D, 0, 3, 0.95);
    surface(grassTexture, BANK_D, BANK_D + STREAM_D, 3, 0.95);
    stream(-STREAM_Z, 1, 0);
    stream(STREAM_Z, -1, 1.7);

    // Front, left, and right arena walls (back wall is handled by OutdoorBackWall.js)
    this.addStaticBoxCollider(ROOM_W, WALL_H, 0.3, new THREE.Vector3(0, WALL_H / 2, ROOM_D / 2), 0, "front-wall-collider");
    this.addStaticBoxCollider(0.3, WALL_H, ROOM_D, new THREE.Vector3(-ROOM_W / 2, WALL_H / 2, 0), 0, "left-wall-collider");
    this.addStaticBoxCollider(0.3, WALL_H, ROOM_D, new THREE.Vector3(ROOM_W / 2, WALL_H / 2, 0), 0, "right-wall-collider");

    // Stream blockers (remove with once a raft is placed)
    // this.streamColliders = [
    //   this.addStaticBoxCollider(ROOM_W, WALL_H, STREAM_D, new THREE.Vector3(0, WALL_H / 2, -STREAM_Z), 0, "upper-stream-blocker"),
    //   this.addStaticBoxCollider(ROOM_W, WALL_H, STREAM_D, new THREE.Vector3(0, WALL_H / 2, STREAM_Z), 0, "lower-stream-blocker"),
    // ];

    this.#buildDocks();
    this.#buildChallengeObjects();
    const destination = this.scene.getObjectByName("third-island-jewel-pedestal");
    this.puzzle = new RaftPuzzle(this, this.scene.getObjectByName("artifact-jewel"), destination, {
      feedback: document.getElementById("raft-feedback"),
    });
    this.escapeSequence = new UfoEscape(this.camera, destination.position);
    this.scene.add(this.escapeSequence);
    addOutdoorForest(this.scene, ROOM_W, [
      -12.4, -11.25, -10.1,
      -1.4, 0, 1.4,
      10.1, 11.25, 12.4,
    ]);
    addOutdoorBackWall(this.scene, stoneTexture, tiledTexture, {
      roomWidth: ROOM_W,
      wallHeight: WALL_H,
      backZ: BACK_Z,
    });
    const status = document.getElementById("scene-status");
    if (status) {
      status.hidden = true;
    }
  }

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

    for (const { mesh: stream, direction } of this.streams) {
      const streamZ = stream.position.z;
      for (const bank of [-1, 1]) {
        const dockX = bank * direction *
          (ROOM_W / 2 - slatGeometry.parameters.width / 2 - 0.5);
        const group = new THREE.Group();
        group.name = `dock-${streamZ}-${bank}`;
        group.position.set(dockX, 0, streamZ + bank * (STREAM_D / 2 + 0.15));
        group.userData.noPlayerCollision = true;
        group.userData.walkableDock = {
          halfWidth: slatGeometry.parameters.width / 2,
          halfDepth: (slatCount - 1) * slatSpacing / 2 + slatGeometry.parameters.depth / 2 + 0.1,
          height: slatY + slatGeometry.parameters.height / 2,
        };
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

        this.addStaticBoxCollider(2.4, 0.9, 1.35, new THREE.Vector3(group.position.x, 0.45, group.position.z), 0, `${group.name}-collider`);
      }
    }
  }

  #buildChallengeObjects() {
    const wood = new THREE.MeshStandardMaterial({ color: 0xb47c43, roughness: 0.9 });
    const bark = new THREE.MeshStandardMaterial({ color: 0x684329, roughness: 1 });
    const foam = new THREE.MeshStandardMaterial({ color: 0xe7eee4, roughness: 1 });
    const metal = new THREE.MeshStandardMaterial({
      color: 0x8997a3, metalness: 0.7, roughness: 0.35,
    });
    const rope = new THREE.MeshStandardMaterial({ color: 0xd6b57a, roughness: 1 });
    const stone = new THREE.MeshStandardMaterial({ color: 0x59636a, roughness: 0.9 });
    const ruby = new THREE.MeshStandardMaterial({
      color: 0xc50920, emissive: 0xff0715, emissiveIntensity: 1.6,
      metalness: 0.15, roughness: 0.2, flatShading: true,
    });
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

    const logs = group("raft-material-logs", 0, 0);
    const logPieces = [];
    for (const [x, z, angle] of [
      [-11, -1, -0.5], [-7, 0.7, 0.6], [-3, -0.6, -0.3],
      [3, 0.9, 0.5], [7, -0.9, -0.7], [11, 0.7, 0.3],
    ]) {
      const log = mesh(logs, new THREE.CylinderGeometry(0.16, 0.18, 1.7, 16),
        [bark, wood, wood], x, 0.18, z);
      log.rotation.set(Math.PI / 2, 0, angle);
      logPieces.push(log);
    }

    const planks = group("raft-material-planks", -14, BACK_Z + 1.1);
    const plankPieces = [];
    for (let layer = 0; layer < 3; layer++) {
      for (let i = 0; i < 4; i++) {
        plankPieces.push(box(planks, 0.45, 0.16, 2.8, wood,
          (i - 1.5) * 0.5 + (layer % 2) * 0.12, 0.08 + layer * 0.16, 0));
      }
    }

    const foamBlocks = group("raft-material-foam", -11.4, BACK_Z + 1.1);
    const foamPieces = [];
    for (let i = 0; i < 3; i++) {
      foamPieces.push(box(foamBlocks, 2.2, 0.35, 0.7, foam, 0, 0.175, (i - 1) * 0.8));
    }
    foamPieces.push(box(foamBlocks, 2.2, 0.35, 0.7, foam, 0, 0.525, 0));

    const metalSheets = group("raft-material-metal", -8.8, BACK_Z + 1.1);
    const metalPieces = [];
    for (let i = 0; i < 4; i++) {
      metalPieces.push(box(metalSheets, 2.2, 0.09, 2.6, metal, i * 0.08, 0.045 + i * 0.11, 0));
    }

    const lashings = group("raft-rope-coils", -6.7, BACK_Z + 1.1);
    for (let i = 0; i < 4; i++) {
      const coil = mesh(lashings, new THREE.TorusGeometry(0.26 + i * 0.1, 0.055, 8, 32),
        rope, 0, 0.07, 0);
      coil.rotation.x = -Math.PI / 2;
    }
    for (const supply of [planks, foamBlocks, metalSheets, lashings]) {
      supply.scale.setScalar(0.65);
      this.addStaticBoxCollider(1.4, 0.5, 1.6, new THREE.Vector3(supply.position.x, 0.25, supply.position.z), 0, `${supply.name}-collider`);
    }
    for (const piece of logPieces) this.materials.register(piece, "log");
    for (const piece of plankPieces) this.materials.register(piece, "wood plank");
    for (const piece of foamPieces) this.materials.register(piece, "foam plank");
    for (const piece of metalPieces) this.materials.register(piece, "metal sheet");
    this.materials.register(lashings, "rope");

    const workbench = group("raft-workbench", -16.3, BACK_Z + 1.2);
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
    box(workbench, 0.1, 0.07, 0.65, wood, -0.65, 1.465, 0.3);
    box(workbench, 0.4, 0.16, 0.18, metal, -0.65, 1.51, -0.02);
    this.addStaticBoxCollider(3.4, 1.5, 1.5, new THREE.Vector3(workbench.position.x, 0.75, workbench.position.z), 0, "workbench-collider");

    const rimShape = new THREE.Shape();
    rimShape.absarc(0, 0, 2.04, 0, Math.PI * 2, false);
    const rimHole = new THREE.Path();
    rimHole.absarc(0, 0, 1.76, 0, Math.PI * 2, true);
    rimShape.holes.push(rimHole);
    const rimGeometry = new THREE.ExtrudeGeometry(rimShape, {
      depth: 0.16, bevelEnabled: false, curveSegments: 64,
    });

    for (const { mesh: stream, direction } of this.streams) {
      const mill = group(`watermill-${stream.position.z < 0 ? "upper" : "lower"}`,
        -(ROOM_W / 2 + 2.5) * direction, stream.position.z);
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
        const paddle = box(wheel, 0.16, 0.65, STREAM_D + 0.16, wood,
          1.9 * Math.cos(angle), 1.9 * Math.sin(angle), 0);
        paddle.rotation.z = angle + direction * Math.PI / 12;
      }
      const axle = mesh(mill, new THREE.CylinderGeometry(0.18, 0.18, STREAM_D + 1.4, 16),
        metal, 0, 1.8, 0);
      axle.rotation.x = Math.PI / 2;
      this.watermills.push({ wheel, direction });
    }

    const artifact = group("jewel-pedestal", ROOM_W / 4, BACK_Z + 0.8);
    box(artifact, 1.6, 0.18, 1.6, stone, 0, 0.09, 0);
    box(artifact, 1.15, 1.14, 1.15, stone, 0, 0.75, 0);
    box(artifact, 1.6, 0.18, 1.6, stone, 0, 1.41, 0);
    const jewel = mesh(artifact, new THREE.OctahedronGeometry(0.48),
      ruby, 0, 2.1, 0);
    jewel.name = "artifact-jewel";
    jewel.scale.y = 1.25;
    const glow = new THREE.PointLight(0xff1025, 10, 9, 2);
    glow.name = "jewel-red-glow";
    jewel.add(glow);
    this.addStaticBoxCollider(1.6, 2.4, 1.6, new THREE.Vector3(artifact.position.x, 1.2, artifact.position.z), 0, "jewel-pedestal-collider");

    const lamp = new THREE.Group();
    lamp.name = "pedestal-wall-lamp";
    lamp.position.set(0, 3.7, -0.65);
    artifact.add(lamp);
    box(lamp, 0.9, 1, 0.18, metal, 0, 0, 0);
    const lens = mesh(lamp, new THREE.SphereGeometry(0.3, 24, 16),
      ruby.clone(), 0, 0, 0.16);
    lens.scale.z = 0.5;
    const lampLight = new THREE.PointLight(0xff1025, 2, 5, 2);
    lampLight.name = "wall-lamp-red-light";
    lampLight.position.z = 0.4;
    lamp.add(lampLight);
    this.sourceGemLamp = { jewel, pedestal: artifact, lens, light: lampLight, lit: true };

    const destination = group("third-island-jewel-pedestal", 0, BANK_D + STREAM_D);
    box(destination, 1.6, 0.18, 1.6, stone, 0, 0.09, 0);
    box(destination, 1.15, 1.14, 1.15, stone, 0, 0.75, 0);
    box(destination, 1.6, 0.18, 1.6, stone, 0, 1.41, 0);
    const indicatorMaterial = new THREE.MeshStandardMaterial({
      color: 0x53141a, emissive: 0xff1025, emissiveIntensity: 0,
      roughness: 0.25,
    });
    box(destination, 0.64, 0.56, 0.12, metal, 0, 0.85, 0.62);
    const indicator = mesh(destination, new THREE.SphereGeometry(0.2, 20, 12),
      indicatorMaterial, 0, 0.85, 0.74);
    indicator.name = "third-island-gem-indicator";
    indicator.scale.z = 0.5;
    const destinationLight = new THREE.PointLight(0xff1025, 0, 7, 2);
    destinationLight.name = "third-island-gem-light";
    destinationLight.position.set(0, 0.85, 0.9);
    destination.add(destinationLight);
    this.addStaticBoxCollider(1.6, 1.6, 1.6, new THREE.Vector3(destination.position.x, 0.8, destination.position.z), 0, "destination-pedestal-collider");

    const wirePoints = [
      [0.58, 0.85, 0], [0.95, 0.85, 0], [0.95, 0.85, -0.7],
      [0.95, 3.7, -0.7], [0, 3.7, -0.7],
    ].map(([x, y, z]) => new THREE.Vector3(x, y, z));
    const wirePath = new THREE.CurvePath();
    for (let i = 1; i < wirePoints.length; i++) {
      wirePath.add(new THREE.LineCurve3(wirePoints[i - 1], wirePoints[i]));
    }
    const wire = mesh(artifact, new THREE.TubeGeometry(wirePath, 64, 0.04, 8, false),
      new THREE.MeshStandardMaterial({ color: 0x24262a, roughness: 0.8 }),
      0, 0, 0);
    wire.name = "pedestal-wall-lamp-wire";
  }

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

  handleKeyDown(event) {
    if (event.repeat) return;
    if (!this.puzzle) return;
    const index = event.code === "KeyE" || event.code === "KeyQ" ? 0
      : event.code === "KeyM" || event.code === "KeyN" ? 1 : -1;
    if (index < 0 && event.code !== "KeyT" && event.code !== "KeyH") return;
    event.preventDefault();
    if (event.code === "KeyT") this.puzzle.testOrContinue();
    else if (event.code === "KeyH") this.puzzle.showHint();
    else if (event.code === "KeyQ" || event.code === "KeyN") this.puzzle.cycle(index === 0 ? this.player1 : this.player2);
    else this.puzzle.interact(index === 0 ? this.player1 : this.player2, index);
  }

  movePlayers(delta, movements) {
    if (this.puzzle?.stage === "complete") return;
    const locked = player => this.puzzle && (this.puzzle.boarded.has(player) || this.puzzle.travel);
    super.movePlayers(delta, {
      movement1: locked(this.player1) ? { forward: 0, right: 0 } : movements.movement1,
      movement2: locked(this.player2) ? { forward: 0, right: 0 } : movements.movement2,
    });
  }

  startEscape() {
    if (!this.isActive) return false;
    return this.escapeSequence ? this.escapeSequence.start() : false;
  }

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

  enablePhysics(physicsEngine) {
    this.physicsEngine = physicsEngine;
    this.physicsEngine.addScene(this.scene);

    this.player1.enablePhysics(this.physicsEngine);
    this.player2.enablePhysics(this.physicsEngine);

    this.controller = new PlayerController(this.physicsEngine);
    this.controller.acticateImpulsesToDynamicBodies(3);

    const { RAPIER, world } = physicsEngine;
    const endZ = ROOM_D / 2;
    world.createCollider(
      RAPIER.ColliderDesc.cuboid(ROOM_W / 2 + 0.7, WALL_H / 2, 0.1)
        .setTranslation(0, WALL_H / 2, -endZ),
    );
    this.initInteractables();
  }

  animate() {
    const waterTime = Math.min(this.waterClock.getDelta(), 0.05);
    this.puzzle?.update(waterTime);
    this.updateSourceGemLamp();
    this.escapeSequence?.update(waterTime);
    this.waterElapsed = (this.waterElapsed || 0) + waterTime;

    for (const { wheel, direction } of this.watermills) {
      wheel.rotation.z = direction * this.waterElapsed * 0.6;
    }

    for (const { mesh, direction, phase, flow, waterTileWidth, waterFlowSpeed } of this.streams) {
      const distance = direction * waterFlowSpeed * this.waterElapsed;
      flow.value = distance;
      mesh.material.map.offset.x = (-distance / waterTileWidth) % 1;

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
  }
}

export default RiverCrossing;