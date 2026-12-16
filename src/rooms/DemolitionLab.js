import * as THREE from 'three';
import Player from "../game/core/Player.js";
import PlayerController from "../game/core/PlayerController.js";
import BaseRoom from "./BaseRoom.js";
import { addMazeStyleDoor } from "./Door.js";
import { logger } from "../website/Logger.js";

const ROOM_W = 26, ROOM_D = 16, WALL_H = 6;
const FLOOR_TILE_H = 1.5;
const BACK_Z = -ROOM_D / 2;
const RAIL_Y = 4, RAIL_Z = -3.5;
const CRANE_HOME_X = -9;
const CRANE_MIN_X = -11.2, CRANE_MAX_X = 4.6;
const CRANE_LOAD_TOLERANCE = 1.1;
const CRANE_MOVE_SPEED = 4.8;
const CRANE_ACCEL = 18;
const CHAIN_ADJUST_SPEED = 1.15;
const MIN_CHAIN_LENGTH = 0.45, MAX_CHAIN_LENGTH = 2.05;
const DEFAULT_CHAIN_LENGTH = 1.1;
const CHAIN_LINK_PITCH = 0.11;
const BALL_R = 0.5;
const STAGED_BALL_Y = 1.5;
const PENDULUM_GRAVITY = 16;
const PENDULUM_DAMPING = 0.55;
const MAX_SWING_ANGLE = 0.95;
const MIN_BREAK_SPEED = 3.1;
const CTRL_X = -5.5, CTRL_Z = 0.5;
const RESET_X = -5.3, RESET_Z = 3.5;
const TABLE_X = 6.5, TABLE_Z = 3.5;
const TABLE_W = 7.8, TABLE_D = 1.8;
const MATERIAL_SPACING = 2.2;
const EX_X0 = 6, EX_X1 = ROOM_W / 2;
const EX_Z0 = BACK_Z, EX_Z1 = -1.5;
const WALL_CHUNK_NAMES = ["bottom", "middle", "top"];
const WALL_CHUNK_H = 0.85;
const WALL_HALF_THICKNESS = 0.2;
const EXIT_DOOR_W = 1.6, EXIT_DOOR_H = 2.2;
const EXIT_GUIDE_DEPTH = 3;
const DOOR_COOP_WINDOW_SEC = 2;
const DOOR_OPEN_DURATION_SEC = 5;

const v = (x, y, z) => new THREE.Vector3(x, y, z);
const mat = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.7, ...extra });
const steel = mat(0x8a9099, { metalness: 0.6, roughness: 0.4 });
const darkSteel = mat(0x30343a, { metalness: 0.5, roughness: 0.5 });
const concrete = mat(0xb4b0a6, { roughness: 0.9 });
const black = mat(0x111111);

class DemolitionLab extends BaseRoom {
    constructor(canvasWidth, canvasHeight, timeLimitMinutes = -1) {
        super(canvasWidth, canvasHeight);
        this.wallChunks = [];
        this.materials = [];
        this.exitDoor = null;
        this.stagedMaterial = null;
        this.chainedMaterial = null;
        this.craneOperator = null;
        this.trolleyVelX = 0;
        this.chainLength = DEFAULT_CHAIN_LENGTH;
        this.swingAngle = 0;
        this.swingVel = 0;
        this.wallImpactCooldown = 0;
        this.resetButtonTimer = 0;
        this.ballShards = null;
        this.shardTime = 0;
        this.currentTime = 0;
        this.roomStartTime = null;
        this.doorOpen = false;
        this.completed = false;
        this.timedOut = false;
        this.setTimeLimit(timeLimitMinutes);
        this.build();
    }

    // Configures the room time limit from a setup value in minutes (-1 disables the timer)
    setTimeLimit(minutes) {
        this.roomTimeLimitMinutes = minutes;
        this.roomStartTime = null;
        if (minutes === -1 || minutes == null || !Number.isFinite(minutes)) {
            this.roomTimeLimitSec = Infinity;
        } else {
            this.roomTimeLimitSec = Math.max(0, minutes * 60);
        }
    }

    // Constructs the room shell, crane assembly, stations, 3-chunk red wall, exit door, and players
    build() {
        this.#setUpCameraAndLights();
        this.#setUpStructure();
        this.#setUpRoomObjects();
        this.#setUpExit();
        this.setUpPlayers();
        this.loadStoneTextures({ floorTileHeight: FLOOR_TILE_H });
    }

    #setUpCameraAndLights() {
        // Fixed elevated camera overlooking the full width of the demolition lab
        this.camera.fov = 55;
        this.camera.far = 200;
        this.camera.position.set(0, 13, ROOM_D / 2 + 9);
        this.camera.lookAt(0, 0, -3);

        this.scene.add(new THREE.AmbientLight(0xffffff, 0.5));
        const sun = new THREE.DirectionalLight(0xffffff, 1.2);
        sun.position.set(-6, 14, 10);
        sun.castShadow = true;
        Object.assign(sun.shadow.camera, { left: -18, right: 18, top: 18, bottom: -18, near: 0.5, far: 60 });
        sun.shadow.mapSize.set(2048, 2048);
        sun.shadow.bias = -0.0005;
        this.scene.add(sun);
    }

    // Builds the floor, perimeter walls, and back-wall exit doorway opening down to floor level
    #setUpStructure() {
        this.#plane(ROOM_W, ROOM_D, v(0, 0, 0), 0, -Math.PI / 2, this.createStoneMaterial(ROOM_W, ROOM_D, "floor"));
        const openingLeft = 10.05, openingRight = 11.95, openingTop = 2.9;
        const leftWidth = openingLeft + ROOM_W / 2;
        const rightWidth = ROOM_W / 2 - openingRight;
        this.#plane(leftWidth, WALL_H, v(-ROOM_W / 2 + leftWidth / 2, WALL_H / 2, BACK_Z)).userData.demolitionStructure = true;
        this.#plane(rightWidth, WALL_H, v(openingRight + rightWidth / 2, WALL_H / 2, BACK_Z)).userData.demolitionStructure = true;
        this.#plane(
            openingRight - openingLeft,
            WALL_H - openingTop,
            v((openingLeft + openingRight) / 2, (WALL_H + openingTop) / 2, BACK_Z),
        ).userData.demolitionStructure = true;
        this.#plane(ROOM_D, WALL_H, v(-ROOM_W / 2, WALL_H / 2, 0), Math.PI / 2).userData.demolitionStructure = true;
        this.#plane(ROOM_D, WALL_H, v(ROOM_W / 2, WALL_H / 2, 0), -Math.PI / 2).userData.demolitionStructure = true;
        this.addStaticBoxCollider(ROOM_W, WALL_H, 0.3, v(0, WALL_H / 2, ROOM_D / 2), 0, "front-wall-collider");
    }

    // Builds the overhead crane rail, trolley, chain, loading station, console, reset button, and material cubes
    #setUpRoomObjects() {
        // Overhead rail spanning the room with side-wall mounting brackets
        this.#box(ROOM_W, 0.3, 0.3, v(0, RAIL_Y, RAIL_Z), darkSteel);
        for (const x of [-ROOM_W / 2 + 0.3, ROOM_W / 2 - 0.3]) {
            this.#box(0.4, 0.5, 0.6, v(x, RAIL_Y, RAIL_Z), steel);
        }

        // Crane trolley, hoist, chain links, and coupling ring (hidden until a ball is chained)
        const craneZ = RAIL_Z;
        this.crane = new THREE.Group();
        this.scene.add(this.crane);
        this.#box(1.6, 0.9, 1.1, v(0, RAIL_Y + 0.6, craneZ), mat(0xf2f2f2), this.crane);
        for (const dx of [-0.55, 0.55]) {
            const wheel = new THREE.Mesh(new THREE.SphereGeometry(0.2, 16, 12), black);
            wheel.position.set(dx, RAIL_Y + 0.1, craneZ);
            wheel.castShadow = true;
            this.crane.add(wheel);
        }
        this.#box(0.6, 0.8, 0.6, v(0, RAIL_Y - 0.55, craneZ), mat(0xe6e6e6), this.crane);
        this.crane.position.x = CRANE_HOME_X;
        this.boom = this.#box(0.2, 0.2, 1, v(CRANE_HOME_X, RAIL_Y - 0.95, craneZ), steel);
        this.boom.userData.noPlayerCollision = true;
        delete this.boom.userData.physics;

        const chainMaterial = mat(0xb7c2cf, { metalness: 0.8, roughness: 0.3 });
        const linkGeometry = new THREE.TorusGeometry(0.08, 0.02, 8, 16);
        this.cable = new THREE.Group();
        this.cable.userData.noPlayerCollision = true;
        for (let i = 0; i < 24; i++) {
            const link = new THREE.Mesh(linkGeometry, chainMaterial);
            link.scale.y = 1.35;
            link.rotation.y = i % 2 ? Math.PI / 2 : 0;
            link.castShadow = true;
            this.cable.add(link);
        }
        this.scene.add(this.cable);

        this.hook = new THREE.Mesh(new THREE.TorusGeometry(0.14, 0.035, 10, 20), darkSteel);
        this.hook.castShadow = true;
        this.hook.visible = false;
        this.hook.userData.noPlayerCollision = true;
        this.scene.add(this.hook);

        this.ball = new THREE.Mesh(new THREE.SphereGeometry(BALL_R, 32, 24), mat(0x2a2a2e, { metalness: 0.7, roughness: 0.35 }));
        this.ball.position.set(CRANE_HOME_X, STAGED_BALL_Y, craneZ);
        this.ball.castShadow = true;
        this.ball.visible = false;
        this.ball.userData.noPlayerCollision = true;
        this.scene.add(this.ball);

        // Crane operator console with status screen (red when unchained, blue when chained)
        this.controlPosition = v(CTRL_X, 0, CTRL_Z);
        const consoleBody = this.#box(1.1, 0.6, 0.7, v(CTRL_X, 1.1, CTRL_Z), mat(0xdcdcdc));
        delete consoleBody.userData.physics;
        this.consoleScreen = new THREE.Mesh(
            new THREE.PlaneGeometry(0.8, 0.3),
            new THREE.MeshStandardMaterial({ color: 0xef4444, emissive: 0xb91c1c, emissiveIntensity: 0.6 }),
        );
        this.consoleScreen.rotation.x = -Math.PI / 2;
        this.consoleScreen.position.set(CTRL_X, 1.41, CTRL_Z);
        this.scene.add(this.consoleScreen);
        for (const dx of [-0.4, 0.4]) {
            for (const dz of [-0.25, 0.25]) {
                this.#box(0.08, 0.8, 0.08, v(CTRL_X + dx, 0.4, CTRL_Z + dz), darkSteel);
            }
        }
        const consoleHitbox = this.#createHitbox(1.3, 1.6, 0.9, v(CTRL_X, 0.8, CTRL_Z), "crane-console-hitbox");
        this.registerInteractable(consoleHitbox, "crane-console");

        this.#updateCraneRig();

        // Crane loading station table beneath the crane's left home position
        this.loadingStationPosition = v(CRANE_HOME_X, 0, RAIL_Z);
        const loadingTop = this.#box(3.2, 0.2, 1.8, v(CRANE_HOME_X, 0.9, RAIL_Z), steel);
        delete loadingTop.userData.physics;
        for (const dx of [-1.4, 1.4]) {
            for (const dz of [-0.7, 0.7]) {
                this.#box(0.18, 0.8, 0.18, v(CRANE_HOME_X + dx, 0.4, RAIL_Z + dz), darkSteel);
            }
        }
        const cradleRing = new THREE.Mesh(new THREE.TorusGeometry(0.36, 0.04, 10, 24), darkSteel);
        cradleRing.rotation.x = Math.PI / 2;
        cradleRing.position.set(CRANE_HOME_X, 1.02, RAIL_Z);
        cradleRing.userData.noPlayerCollision = true;
        this.scene.add(cradleRing);

        const loadingHitbox = this.#createHitbox(3.3, 1.6, 1.9, v(CRANE_HOME_X, 0.8, RAIL_Z), "loading-station-hitbox");
        this.registerInteractable(loadingHitbox, "loading-station");

        // Concrete slab with a red reset button to restore broken or tumbled wall chunks
        this.scanner = this.#box(1.4, 0.4, 1.4, v(RESET_X, 0.2, RESET_Z), concrete);
        delete this.scanner.userData.physics;
        const buttonBase = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.42, 0.08, 24), darkSteel);
        buttonBase.position.set(RESET_X, 0.44, RESET_Z);
        buttonBase.castShadow = true;
        buttonBase.userData.noPlayerCollision = true;
        this.scene.add(buttonBase);

        this.resetButtonMesh = new THREE.Mesh(
            new THREE.CylinderGeometry(0.28, 0.3, 0.12, 24),
            mat(0xd93645, { emissive: 0x6b111a, emissiveIntensity: 0.45, roughness: 0.35 }),
        );
        this.resetButtonMesh.position.set(RESET_X, 0.51, RESET_Z);
        this.resetButtonMesh.castShadow = true;
        this.resetButtonMesh.userData.noPlayerCollision = true;
        this.scene.add(this.resetButtonMesh);

        const resetHitbox = this.#createHitbox(1.5, 1.0, 1.5, v(RESET_X, 0.5, RESET_Z), "reset-wall-hitbox");
        this.registerInteractable(resetHitbox, "reset-wall");

        // Materials table trimmed to the outer cubes so the end materials can also be reached from the sides
        this.#box(TABLE_W, 0.2, TABLE_D, v(TABLE_X, 1, TABLE_Z), mat(0x7a5230));
        for (const dx of [-(TABLE_W / 2 - 0.25), TABLE_W / 2 - 0.25]) {
            for (const dz of [-(TABLE_D / 2 - 0.2), TABLE_D / 2 - 0.2]) {
                this.#box(0.2, 1, 0.2, v(TABLE_X + dx, 0.5, TABLE_Z + dz), mat(0x5a3b20));
            }
        }
        const materials = [
            mat(0xc58b4a), // wood
            mat(0xa0a7b0, { metalness: 0.7, roughness: 0.3 }), // steel
            mat(0x9a9a9a, { roughness: 1 }), // stone
            mat(0x9fd8ee, { transparent: true, opacity: 0.6, roughness: 0.1 }), // glass
        ];
        const materialNames = ["Wood", "Steel", "Stone", "Glass"];
        this.materials = [];
        materials.forEach((material, i) => {
            const x = TABLE_X + (i - (materialNames.length - 1) / 2) * MATERIAL_SPACING;
            const slug = materialNames[i].toLowerCase();
            const cube = this.#box(0.8, 0.8, 0.8, v(x, 1.5, TABLE_Z), material);
            delete cube.userData.physics;

            const hitbox = this.#createHitbox(0.85, 1.6, TABLE_D + 0.4, v(x, 0.8, TABLE_Z), `material-${slug}-hitbox`);
            this.registerInteractable(hitbox, `material-${slug}`, true);

            this.materials.push({
                name: slug,
                material,
                cube,
                hitbox,
                home: cube.position.clone(),
                heldBy: null,
            });

            const labelCanvas = document.createElement("canvas");
            labelCanvas.width = 256;
            labelCanvas.height = 96;
            const context = labelCanvas.getContext("2d");
            context.fillStyle = "rgba(25, 30, 36, 0.9)";
            context.fillRect(0, 0, labelCanvas.width, labelCanvas.height);
            context.fillStyle = "#ffffff";
            context.font = "96px monospace";
            context.textAlign = "center";
            context.textBaseline = "middle";
            context.fillText(materialNames[i], labelCanvas.width / 2, labelCanvas.height / 2);

            const labelTexture = new THREE.CanvasTexture(labelCanvas);
            labelTexture.colorSpace = THREE.SRGBColorSpace;
            const label = new THREE.Mesh(
                new THREE.PlaneGeometry(0.68, 0.19),
                new THREE.MeshBasicMaterial({ map: labelTexture, transparent: true, depthWrite: false }),
            );
            label.position.set(0, 0, 0.411);
            label.userData.noPlayerCollision = true;
            cube.add(label);
        });
    }

    // Builds the flush exit enclosure, the 3-chunk red barrier, and the co-op exit door
    #setUpExit() {
        const exW = EX_X1 - EX_X0, exD = EX_Z1 - EX_Z0;
        const exCx = (EX_X0 + EX_X1) / 2, exCz = (EX_Z0 + EX_Z1) / 2;

        // Flush floor border marking the exit zone at y = 0 without requiring autostep
        const exitFloorInlay = new THREE.Mesh(
            new THREE.PlaneGeometry(exW, exD),
            this.createStoneMaterial(exW, exD, "floor"),
        );
        exitFloorInlay.rotation.x = -Math.PI / 2;
        exitFloorInlay.position.set(exCx, 0.005, exCz);
        exitFloorInlay.receiveShadow = true;
        exitFloorInlay.userData.noPlayerCollision = true;
        this.scene.add(exitFloorInlay);

        // Solid south enclosure wall forcing players to breach the red wall at EX_X0
        this.structureWall = this.#box(exW, 1.6, 0.3, v(exCx, 0.8, EX_Z1), this.createStoneMaterial(exW, 1.6));
        this.structureWall.userData.demolitionStructure = true;

        // Three stacked red wall chunks (bottom, middle, top); Rapier colliders are attached in enablePhysics()
        const wallMat = mat(0xd9444a);
        const seamMat = mat(0x520d11);

        this.wallChunks = WALL_CHUNK_NAMES.map((name, index) => {
            const homeY = (index + 0.5) * WALL_CHUNK_H;
            const group = new THREE.Group();
            group.position.set(EX_X0, homeY, exCz);

            const body = new THREE.Mesh(new THREE.BoxGeometry(0.36, WALL_CHUNK_H - 0.03, exD), wallMat);
            body.castShadow = true;
            body.receiveShadow = true;
            group.add(body);

            if (index > 0) {
                const seam = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.04, exD + 0.04), seamMat);
                seam.position.y = -WALL_CHUNK_H / 2;
                group.add(seam);
            }

            this.scene.add(group);

            return {
                name,
                index,
                group,
                body: null,
                collider: null,
                homePos: v(EX_X0, homeY, exCz),
                depth: exD,
                intact: true,
                tumbled: false,
            };
        });

        // Flush exit doorway, interactable backing collider, and rear exit lane guides
        const doorX = exCx + 1.5;
        const doorZ = EX_Z0 + 0.2;
        this.exitDoorPosition = v(doorX, 0, doorZ);
        const doorPanel = addMazeStyleDoor(this.scene, {
            x: doorX,
            y: 0,
            z: doorZ,
            width: EXIT_DOOR_W,
            height: EXIT_DOOR_H,
        });

        const doorBacking = this.#createHitbox(
            EXIT_DOOR_W,
            EXIT_DOOR_H,
            0.4,
            v(doorX, EXIT_DOOR_H / 2, doorZ),
            "exit-door-backing",
        );
        this.registerInteractable(doorBacking, "door-exit");

        // Side, rear, and floor colliders behind the doorway so players stay inside the exit lane once open
        this.#plane(EXIT_DOOR_W + 0.6, EXIT_GUIDE_DEPTH, v(doorX, 0, doorZ - EXIT_GUIDE_DEPTH / 2), 0, -Math.PI / 2, this.createStoneMaterial(EXIT_DOOR_W + 0.6, EXIT_GUIDE_DEPTH, "floor"));
        this.addStaticBoxCollider(0.3, WALL_H, EXIT_GUIDE_DEPTH, v(doorX - EXIT_DOOR_W / 2 - 0.15, WALL_H / 2, doorZ - EXIT_GUIDE_DEPTH / 2));
        this.addStaticBoxCollider(0.3, WALL_H, EXIT_GUIDE_DEPTH, v(doorX + EXIT_DOOR_W / 2 + 0.15, WALL_H / 2, doorZ - EXIT_GUIDE_DEPTH / 2));
        this.addStaticBoxCollider(EXIT_DOOR_W, WALL_H, 0.4, v(doorX, WALL_H / 2, doorZ - EXIT_GUIDE_DEPTH));

        this.exitDoor = {
            x: doorX,
            z: doorZ,
            width: EXIT_DOOR_W,
            height: EXIT_DOOR_H,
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

    // Creates an invisible box mesh without userData.physics so registerInteractable builds a single collider
    #createHitbox(w, h, d, pos, name = "") {
        const mesh = new THREE.Mesh(
            new THREE.BoxGeometry(w, h, d),
            new THREE.MeshBasicMaterial({ visible: false }),
        );
        mesh.position.copy(pos);
        if (name) mesh.name = name;
        this.scene.add(mesh);
        return mesh;
    }

    #plane(w, h, pos, rotY = 0, rotX = 0, material = this.createStoneMaterial(w, h)) {
        const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), material);
        mesh.position.copy(pos);
        mesh.rotation.set(rotX, rotY, 0);
        mesh.receiveShadow = true;
        if (rotX === 0) mesh.userData.playerWall = true;
        this.scene.add(mesh);
        mesh.userData.physics = { mass: 0, restitution: 0 };
        return mesh;
    }

    #box(w, h, d, pos, material, parent = this.scene) {
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
        mesh.position.copy(pos);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        parent.add(mesh);
        if (parent === this.scene) mesh.userData.physics = { mass: 0, restitution: 0 };
        return mesh;
    }

    // Spawns Player 1 and Player 2 at floor level near the front of the room
    setUpPlayers() {
        const geometry = new THREE.CapsuleGeometry(0.3, 1, 8, 8);
        geometry.computeBoundingBox();
        const spawnHeight = -geometry.boundingBox.min.y + 0.1;
        const materialR = new THREE.MeshStandardMaterial({ color: 0xff0000 });
        const materialB = new THREE.MeshStandardMaterial({ color: 0x0000ff });

        const mesh1 = new THREE.Mesh(geometry, materialR);
        mesh1.castShadow = true;
        mesh1.position.set(-5, spawnHeight, 7);
        this.scene.add(mesh1);

        const mesh2 = new THREE.Mesh(geometry, materialB);
        mesh2.castShadow = true;
        mesh2.position.set(5, spawnHeight, 7);
        this.scene.add(mesh2);

        this.setPlayer1(Player.withModel(mesh1, "player1", 0xd93645));
        this.setPlayer2(Player.withModel(mesh2, "player2", 0x287bd1));
    }

    // Attaches Rapier physics, character controller, wall chunk colliders, and queued interactables
    enablePhysics(physicsEngine) {
        this.physicsEngine = physicsEngine;
        this.physicsEngine.addScene(this.scene);

        // Create direct Rapier bodies & colliders for the 3 wall chunks so we can toggle and reposition them
        const RAPIER = this.physicsEngine.RAPIER;
        for (const chunk of this.wallChunks) {
            const bodyDesc = RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(
                chunk.homePos.x,
                chunk.homePos.y,
                chunk.homePos.z,
            );
            const body = this.physicsEngine.world.createRigidBody(bodyDesc);
            const colliderDesc = RAPIER.ColliderDesc.cuboid(
                WALL_HALF_THICKNESS,
                WALL_CHUNK_H / 2,
                chunk.depth / 2,
            );
            const collider = this.physicsEngine.world.createCollider(colliderDesc, body);
            chunk.body = body;
            chunk.collider = collider;
        }

        this.player1.enablePhysics(this.physicsEngine);
        this.player2.enablePhysics(this.physicsEngine);

        this.controller = new PlayerController(this.physicsEngine);
        this.controller.acticateImpulsesToDynamicBodies(3);

        // Initialize all interactables queued during build()
        this.initInteractables();
    }

    // Freezes movement for the player currently operating the crane console
    movePlayers(deltaTime, movements) {
        super.movePlayers(deltaTime, {
            movement1: this.craneOperator === "player1" ? { forward: 0, right: 0 } : movements.movement1,
            movement2: this.craneOperator === "player2" ? { forward: 0, right: 0 } : movements.movement2,
        });
    }

    // Returns true once all 3 barrier chunks have been destroyed
    #isWallBreached() {
        return this.wallChunks.every((chunk) => !chunk.intact);
    }

    // Determines whether a player has stepped across the exit doorway plane into the exit lane
    #isPlayerPastDoor(player, door) {
        if (!player?.mesh) return false;
        const { x, z } = player.mesh.position;
        return z <= door.z && Math.abs(x - door.x) <= door.width;
    }

    // Checks whether the player's interaction sensor box overlaps the exit door backing collider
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

    // Keeps both the Three.js mesh and Rapier kinematic body aligned when repositioning a player
    #movePlayerTo(player, x, z) {
        if (!player?.mesh) return;
        player.mesh.position.set(x, player.mesh.position.y, z);
        if (player.body) {
            player.body.setTranslation(player.mesh.position, true);
            player.body.setNextKinematicTranslation(player.mesh.position);
        }
    }

    // Swings the open exit door, completes the room when both players pass, or nudges a lone player back on timeout
    #doorIsOpen(door, elapsedTime, deltaTime) {
        door.panel.rotation.y = Math.min(
            Math.PI / 2,
            door.panel.rotation.y + deltaTime * 2,
        );

        // Complete the room and return to the maze once both players cross the open doorway
        if (
            this.#isPlayerPastDoor(this.player1, door) &&
            this.#isPlayerPastDoor(this.player2, door)
        ) {
            door.used = true;
            this.completed = true;

            door.open = false;
            this.doorOpen = false;
            door.closeAtTime = 0;
            door.panel.rotation.y = 0;
            door.backing?.userData?.collider?.setEnabled(true);

            this.player1.removeFromRange("door-exit");
            this.player2.removeFromRange("door-exit");

            this.#movePlayerTo(this.player1, this.player1.mesh.position.x, door.z + 2.5);
            this.#movePlayerTo(this.player2, this.player2.mesh.position.x, door.z + 2.5);

            return { switchRoom: "maze" };
        }

        // Close the door and restore collision once the open window expires
        if (elapsedTime >= door.closeAtTime) {
            door.open = false;
            this.doorOpen = false;
            door.closeAtTime = 0;
            door.backing?.userData?.collider?.setEnabled(true);

            for (const player of [this.player1, this.player2]) {
                if (
                    player?.mesh &&
                    Math.abs(player.mesh.position.x - door.x) <= door.width &&
                    player.mesh.position.z <= door.z + 0.35
                ) {
                    this.#movePlayerTo(player, door.x, door.z + 2.5);
                }

                if (this.#isPlayerInDoorRange(player, door) && !player.getInRange().includes("door-exit")) {
                    player.addToRange("door-exit");
                }
            }
        }

        return null;
    }

    // Checks the room time limit against the animate clock and returns players to the maze if time expires
    #updateRoomTimer(elapsedTime) {
        if (this.completed || this.timedOut || !Number.isFinite(this.roomTimeLimitSec)) {
            return null;
        }

        if (elapsedTime - this.roomStartTime < this.roomTimeLimitSec) return null;

        this.timedOut = true;
        this.craneOperator = null;
        return { switchRoom: "maze" };
    }

    // Syncs a wall chunk's Rapier collider and kinematic rigid body with its transform and active state
    #syncChunkPhysics(chunk, enabled, pos = chunk.homePos, rotZ = 0) {
        if (!chunk?.collider || !chunk?.body) return;
        const quat = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, rotZ));

        chunk.collider.setEnabled(enabled);
        chunk.body.setTranslation(pos, true);
        chunk.body.setRotation(quat, true);
        chunk.body.setNextKinematicTranslation(pos);
        chunk.body.setNextKinematicRotation(quat);
        this.physicsEngine?.world?.updateSceneQueries();
    }

    // Removes a single wall chunk from the scene and disables its physics barrier
    #destroyChunk(chunk) {
        if (!chunk || !chunk.intact) return;
        chunk.intact = false;
        chunk.tumbled = false;
        chunk.group.visible = false;
        this.#syncChunkPhysics(chunk, false);
    }

    // Topples all remaining intact chunks forward (+X) onto the floor without restoring broken chunks
    #tumbleWall() {
        const remainingChunks = this.wallChunks.filter((chunk) => chunk.intact);
        if (remainingChunks.length === 0) return;

        remainingChunks.forEach((chunk, stackIndex) => {
            chunk.tumbled = true;
            const fallenPos = v(
                EX_X0 + 0.55 + stackIndex * 0.3,
                0.22 + stackIndex * 0.36,
                chunk.homePos.z,
            );
            const fallenRotZ = -Math.PI / 2 + 0.08 * (stackIndex + 1);
            chunk.group.position.copy(fallenPos);
            chunk.group.rotation.set(0, 0, fallenRotZ);
            this.#syncChunkPhysics(chunk, true, fallenPos, fallenRotZ);
        });
    }

    // Spawns short-lived glass fragments when the glass wrecking ball shatters on impact
    #spawnGlassBallShards(impactPos, material) {
        if (this.ballShards) {
            for (const shard of this.ballShards.children) shard.geometry.dispose();
            this.ballShards.removeFromParent();
        }

        this.ballShards = new THREE.Group();
        this.ballShards.userData.noPlayerCollision = true;
        this.ballShards.position.copy(impactPos);

        for (let i = 0; i < 14; i++) {
            const shard = new THREE.Mesh(new THREE.TetrahedronGeometry(0.14, 0), material);
            const angle = (i / 14) * Math.PI * 2;
            shard.userData.vel = new THREE.Vector3(
                -1.2 - Math.random() * 1.8,
                1.2 + Math.random() * 2.2,
                Math.sin(angle) * (1.5 + Math.random() * 1.5),
            );
            this.ballShards.add(shard);
        }

        this.scene.add(this.ballShards);
        this.shardTime = 0;
    }

    // Restores all 3 wall chunks to their upright starting state and clears any player out of the wall plane
    #resetWall() {
        for (const chunk of this.wallChunks) {
            chunk.intact = true;
            chunk.tumbled = false;
            chunk.group.visible = true;
            chunk.group.position.copy(chunk.homePos);
            chunk.group.rotation.set(0, 0, 0);
            this.#syncChunkPhysics(chunk, true, chunk.homePos, 0);
        }

        // Nudge any player standing inside the wall or fallen rubble zone out to the safe side
        for (const player of [this.player1, this.player2]) {
            if (!player?.mesh) continue;
            const { x, z } = player.mesh.position;
            if (x >= EX_X0 - 0.8 && x <= EX_X0 + 1.8 && z >= EX_Z0 && z <= EX_Z1) {
                player.mesh.position.x = EX_X0 - 1.2;
                if (player.body) {
                    player.body.setTranslation(player.mesh.position, true);
                    player.body.setNextKinematicTranslation(player.mesh.position);
                }
            }
        }
    }

    // Logs a crane/wall impact outcome attributed to the active crane operator if one is locked in
    #logWallEvent(actionName) {
        if (this.craneOperator) {
            logger.logAction(actionName, this.craneOperator);
        } else {
            logger.logAction(actionName);
        }
    }

    // Evaluates material type, swing speed, and vertical hit height when the chained ball strikes the wall
    #handleWallImpact(hitChunk, impactSpeed) {
        if (!this.chainedMaterial || !hitChunk) return;

        const matName = this.chainedMaterial.name;

        if (impactSpeed < MIN_BREAK_SPEED) {
            this.#logWallEvent(`wall_rammed_${matName}_${hitChunk.name}`);
            return;
        }

        if (matName === "glass") {
            // Glass breaks nothing, shatters on impact, respawns on the table, and clears the hook
            this.#logWallEvent(`glass_ball_shattered_${hitChunk.name}`);
            this.#spawnGlassBallShards(this.ball.position, this.chainedMaterial.material);
            this.chainedMaterial.cube.visible = true;
            this.chainedMaterial = null;
            this.swingAngle = Math.min(this.swingAngle, 0);
            this.swingVel = 0;
            this.#updateCraneRig();
            return;
        }

        if (matName === "wood") {
            // Wood rebounds cleanly without breaking any chunk
            this.#logWallEvent(`wall_rammed_wood_${hitChunk.name}`);
            return;
        }

        if (matName === "stone") {
            // Stone breaks only the top chunk
            if (hitChunk.name === "top") {
                this.#destroyChunk(hitChunk);
                this.#logWallEvent("wall_top_broken_stone");
            } else {
                this.#logWallEvent(`wall_rammed_stone_${hitChunk.name}`);
            }
            return;
        }

        if (matName === "steel") {
            if (hitChunk.name === "middle") {
                // Hitting the middle chunk with metal shatters all remaining chunks and clears the exit
                for (const chunk of this.wallChunks) {
                    this.#destroyChunk(chunk);
                }
                this.#logWallEvent("wall_broken_steel");
            } else if (hitChunk.name === "top") {
                // Hitting the top chunk with metal breaks only the top section
                this.#destroyChunk(hitChunk);
                this.#logWallEvent("wall_top_broken_steel");
            } else if (hitChunk.name === "bottom") {
                // Hitting the bottom chunk with metal knocks out the base and tumbles remaining sections
                this.#tumbleWall();
                this.#logWallEvent("wall_tumbled_steel");
            }
        }
    }

    // Updates crane trolley movement, chain length, pendulum swing, and red wall collision checks
    #updateCranePhysics(deltaTime, inputs) {
        if (this.wallImpactCooldown > 0) {
            this.wallImpactCooldown = Math.max(0, this.wallImpactCooldown - deltaTime);
        }

        const operatorInput =
            this.craneOperator === "player1"
                ? inputs?.movement1
                : this.craneOperator === "player2"
                  ? inputs?.movement2
                  : null;

        const moveRight = operatorInput?.right ?? 0;
        const moveUp = operatorInput?.forward ?? 0;

        // Adjust chain length when an operator is locked in (Up raises ball, Down lowers ball)
        if (moveUp !== 0) {
            this.chainLength = THREE.MathUtils.clamp(
                this.chainLength - moveUp * CHAIN_ADJUST_SPEED * deltaTime,
                MIN_CHAIN_LENGTH,
                MAX_CHAIN_LENGTH,
            );
        }

        // Accelerate trolley horizontally along the rail and compute its acceleration to drive pendulum swing
        const prevVelX = this.trolleyVelX;
        const targetVelX = moveRight * CRANE_MOVE_SPEED;
        const accelStep = CRANE_ACCEL * deltaTime;
        if (this.trolleyVelX < targetVelX) {
            this.trolleyVelX = Math.min(targetVelX, this.trolleyVelX + accelStep);
        } else if (this.trolleyVelX > targetVelX) {
            this.trolleyVelX = Math.max(targetVelX, this.trolleyVelX - accelStep);
        }

        let nextX = this.crane.position.x + this.trolleyVelX * deltaTime;
        if (nextX < CRANE_MIN_X) {
            nextX = CRANE_MIN_X;
            this.trolleyVelX = 0;
        } else if (nextX > CRANE_MAX_X) {
            nextX = CRANE_MAX_X;
            this.trolleyVelX = 0;
        }
        this.crane.position.x = nextX;
        const trolleyAccelX = deltaTime > 0 ? (this.trolleyVelX - prevVelX) / deltaTime : 0;

        // Integrate pendulum angular motion when a wrecking ball is chained, otherwise settle to vertical
        if (this.chainedMaterial) {
            const effectiveLen = this.chainLength + BALL_R;
            const angularAccel =
                -(PENDULUM_GRAVITY / effectiveLen) * Math.sin(this.swingAngle) -
                (trolleyAccelX / effectiveLen) * Math.cos(this.swingAngle) -
                PENDULUM_DAMPING * this.swingVel;

            this.swingVel += angularAccel * deltaTime;
            this.swingAngle = THREE.MathUtils.clamp(
                this.swingAngle + this.swingVel * deltaTime,
                -MAX_SWING_ANGLE,
                MAX_SWING_ANGLE,
            );
        } else {
            this.swingAngle *= Math.max(0, 1 - 8 * deltaTime);
            this.swingVel = 0;
        }

        this.#updateCraneRig();

        // Check if the chained wrecking ball strikes any intact upright wall chunk
        if (!this.chainedMaterial) return;

        const wallLeftX = EX_X0 - WALL_HALF_THICKNESS;
        const ballRightX = this.ball.position.x + BALL_R;
        if (ballRightX < wallLeftX) return;

        const standingChunks = this.wallChunks.filter((chunk) => chunk.intact && !chunk.tumbled);
        if (standingChunks.length === 0) return;

        const ballY = this.ball.position.y;
        const overlapping = standingChunks.filter((chunk) => {
            const halfH = WALL_CHUNK_H / 2;
            return ballY + BALL_R * 0.65 >= chunk.homePos.y - halfH && ballY - BALL_R * 0.65 <= chunk.homePos.y + halfH;
        });
        if (overlapping.length === 0) return;

        // Pick the upright chunk whose vertical center is closest to the wrecking ball's center
        const hitChunk = overlapping.reduce((closest, chunk) =>
            Math.abs(chunk.homePos.y - ballY) < Math.abs(closest.homePos.y - ballY) ? chunk : closest,
        );

        const effectiveLen = this.chainLength + BALL_R;
        const impactSpeed = Math.max(
            0,
            this.trolleyVelX + effectiveLen * this.swingVel * Math.cos(this.swingAngle),
        );

        // Rebound the ball outside the wall plane so it never clips through standing chunks
        const anchorX = this.crane.position.x;
        const attachDist = this.chainLength + BALL_R - 0.06;
        const maxOffsetX = Math.max(-attachDist * 0.9, Math.min(attachDist * 0.9, wallLeftX - BALL_R - 0.01 - anchorX));
        this.swingAngle = Math.asin(THREE.MathUtils.clamp(maxOffsetX / attachDist, -0.95, 0.95));
        this.swingVel = -Math.max(0.8, Math.abs(this.swingVel) * 0.45);
        this.trolleyVelX = Math.min(0, this.trolleyVelX);
        this.#updateCraneRig();

        if (this.wallImpactCooldown <= 0) {
            this.wallImpactCooldown = 0.25;
            this.#handleWallImpact(hitChunk, impactSpeed);
        }
    }

    // Updates the boom, dynamic chain links, hook, console screen color, and wrecking ball transforms
    #updateCraneRig() {
        if (!this.crane || !this.boom || !this.cable || !this.hook || !this.ball) return;

        const hasChainedBall = Boolean(this.chainedMaterial);
        this.hook.visible = hasChainedBall;

        if (this.consoleScreen?.material) {
            this.consoleScreen.material.color.setHex(hasChainedBall ? 0x3b82f6 : 0xef4444);
            this.consoleScreen.material.emissive.setHex(hasChainedBall ? 0x1d4ed8 : 0xb91c1c);
        }

        const anchorX = this.crane.position.x;
        const anchorY = RAIL_Y - 0.95;
        const anchorZ = RAIL_Z;
        this.boom.position.set(anchorX, anchorY, anchorZ);

        const dirX = Math.sin(this.swingAngle);
        const dirY = -Math.cos(this.swingAngle);
        const hookX = anchorX + dirX * this.chainLength;
        const hookY = anchorY + dirY * this.chainLength;
        this.hook.position.set(hookX, hookY, anchorZ);
        this.hook.rotation.z = this.swingAngle;

        const links = this.cable.children;
        const visibleCount = Math.min(
            links.length,
            Math.max(2, Math.round(this.chainLength / CHAIN_LINK_PITCH)),
        );
        for (let i = 0; i < links.length; i++) {
            const link = links[i];
            if (i >= visibleCount) {
                link.visible = false;
                continue;
            }
            link.visible = true;
            const t = (i + 0.5) / visibleCount;
            link.position.set(
                anchorX + dirX * this.chainLength * t,
                anchorY + dirY * this.chainLength * t,
                anchorZ,
            );
            link.rotation.z = this.swingAngle;
        }

        if (this.chainedMaterial) {
            this.ball.visible = true;
            this.ball.material = this.chainedMaterial.material;
            const attachDist = this.chainLength + BALL_R - 0.06;
            this.ball.position.set(
                anchorX + dirX * attachDist,
                anchorY + dirY * attachDist,
                anchorZ,
            );
            this.ball.rotation.z = this.swingAngle;
        } else if (this.stagedMaterial) {
            this.ball.visible = true;
            this.ball.material = this.stagedMaterial.material;
            this.ball.position.set(CRANE_HOME_X, STAGED_BALL_Y, RAIL_Z);
            this.ball.rotation.set(0, 0, 0);
        } else {
            this.ball.visible = false;
        }
    }

    // Handles console lock-in, material staging, crane ball connection, wall reset, and co-op exit door
    interact(playerName, actionType) {
        const isValidAction =
            (playerName === "player1" && actionType === 0) ||
            (playerName === "player2" && actionType === 1);
        if (!isValidAction) return null;

        // Release the active operator from the crane console on a second interact press
        if (this.craneOperator === playerName) {
            this.craneOperator = null;
            logger.logAction("crane_console_released", playerName);
            return null;
        }

        const player = playerName === "player1" ? this.player1 : this.player2;
        const inRange = player?.getInRange() ?? [];

        // Lock into the crane console if it is in range and not currently occupied by the other player
        if (inRange.includes("crane-console")) {
            if (this.craneOperator) {
                logger.logAction("crane_console_occupied", playerName);
                return null;
            }
            this.craneOperator = playerName;
            logger.logAction("crane_console_interact", playerName);
            return null;
        }

        // Reset the 3-chunk red wall when a player presses the red button on the concrete slab
        if (inRange.includes("reset-wall")) {
            this.resetButtonTimer = 0.25;
            this.#resetWall();
            logger.logAction("reset_wall", playerName);
            return null;
        }

        // Stage or swap a material onto the loading station cradle, or log if a ball is already connected
        const materialTarget = inRange.find((name) => name.startsWith("material-"));
        if (materialTarget) {
            const entry = this.materials.find((m) => `material-${m.name}` === materialTarget);
            if (!entry) return null;

            if (this.chainedMaterial) {
                logger.logAction(`stage_ball_${entry.name}_blocked_crane_connected`, playerName);
                return null;
            }

            if (entry !== this.stagedMaterial) {
                if (this.stagedMaterial) {
                    this.stagedMaterial.cube.visible = true;
                }
                this.stagedMaterial = entry;
                entry.cube.visible = false;
                this.#updateCraneRig();
                logger.logAction(`stage_ball_${entry.name}`, playerName);
            }
            return null;
        }

        // Attach a staged ball onto the hook or dismount an attached ball back onto the loading cradle
        if (inRange.includes("loading-station")) {
            const craneAtLoader = Math.abs(this.crane.position.x - CRANE_HOME_X) <= CRANE_LOAD_TOLERANCE;
            if (!craneAtLoader) {
                logger.logAction("loading_station_crane_out_of_range", playerName);
                return null;
            }

            if (this.stagedMaterial && !this.chainedMaterial) {
                this.chainedMaterial = this.stagedMaterial;
                this.stagedMaterial = null;
                this.#updateCraneRig();
                logger.logAction(`connect_ball_${this.chainedMaterial.name}`, playerName);
            } else if (this.chainedMaterial) {
                this.stagedMaterial = this.chainedMaterial;
                this.chainedMaterial = null;
                this.swingAngle = 0;
                this.swingVel = 0;
                this.#updateCraneRig();
                logger.logAction(`disconnect_ball_${this.stagedMaterial.name}`, playerName);
            } else {
                logger.logAction("loading_station_empty", playerName);
            }
            return null;
        }

        // Log and handle exit door interactions once the red wall barrier has been breached
        if (inRange.includes("door-exit") && this.exitDoor) {
            logger.logAction("door_interact_exit", playerName);

            if (!this.#isWallBreached() || this.exitDoor.used || this.exitDoor.open) {
                return null;
            }

            this.exitDoor.interactions[playerName] = this.currentTime;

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
                this.doorOpen = true;
                this.exitDoor.closeAtTime = this.currentTime + DOOR_OPEN_DURATION_SEC;
                this.exitDoor.backing?.userData?.collider?.setEnabled(false);

                logger.logAction("door_unlocked_exit", playerName);
            }
            return null;
        }

        return null;
    }

    // Updates room timer, crane pendulum physics, exit door state, reset button, and glass shards each frame
    animate(elapsedTime, deltaTime, inputs) {
        this.currentTime = elapsedTime;
        if (this.roomStartTime === null) this.roomStartTime = elapsedTime;

        const timeoutSwitch = this.#updateRoomTimer(elapsedTime);
        if (timeoutSwitch) return timeoutSwitch;

        this.#updateCranePhysics(deltaTime, inputs);

        if (this.exitDoor) {
            if (this.exitDoor.open) {
                const switchRoom = this.#doorIsOpen(this.exitDoor, elapsedTime, deltaTime);
                if (switchRoom) return switchRoom;
            } else if (this.exitDoor.panel.rotation.y > 0) {
                this.exitDoor.panel.rotation.y = Math.max(
                    0,
                    this.exitDoor.panel.rotation.y - deltaTime * 2,
                );
            }
        }

        if (this.resetButtonMesh) {
            if (this.resetButtonTimer > 0) {
                this.resetButtonTimer = Math.max(0, this.resetButtonTimer - deltaTime);
                this.resetButtonMesh.position.y = 0.47;
            } else {
                this.resetButtonMesh.position.y = 0.51;
            }
        }

        if (this.ballShards) {
            this.shardTime += deltaTime;
            for (const shard of this.ballShards.children) {
                shard.userData.vel.y -= 9.8 * deltaTime;
                shard.position.addScaledVector(shard.userData.vel, deltaTime);
                shard.rotation.x += 5 * deltaTime;
                shard.rotation.y += 4 * deltaTime;
            }
            if (this.shardTime >= 0.9) {
                for (const shard of this.ballShards.children) shard.geometry.dispose();
                this.ballShards.removeFromParent();
                this.ballShards = null;
            }
        }

        return null;
    }
}

export default DemolitionLab;