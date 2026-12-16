import * as THREE from 'three';
import Player from "../game/core/Player.js";
import PlayerController from "../game/core/PlayerController.js";
import BaseRoom from "./BaseRoom.js";
import { addMazeStyleDoor } from "./Door.js";

const ROOM_W = 26, ROOM_D = 16, WALL_H = 6;
const FLOOR_TILE_H = 1.5;
const BACK_Z = -ROOM_D / 2;
const RAIL_Y = 4, RAIL_Z = -3.5;
const CRANE_HOME_X = -9;
const CRANE_LOAD_TOLERANCE = 1.1;
const BALL_R = 0.5;
const STAGED_BALL_Y = 1.5;
const DEFAULT_CHAIN_LENGTH = 1.1;
const CHAIN_LINK_PITCH = 0.11;
const CTRL_X = -5.5, CTRL_Z = 0.5;
const RESET_X = -5.3, RESET_Z = 3.5;
const TABLE_X = 6.5, TABLE_Z = 3.5;
const TABLE_W = 7.8, TABLE_D = 1.8;
const MATERIAL_SPACING = 2.2;
const EX_X0 = 6, EX_X1 = ROOM_W / 2;
const EX_Z0 = BACK_Z, EX_Z1 = -1.5;
const WALL_CHUNK_NAMES = ["bottom", "middle", "top"];
const WALL_CHUNK_H = 0.85;
const EXIT_DOOR_W = 1.6, EXIT_DOOR_H = 2.2;
const EXIT_GUIDE_DEPTH = 3;

const v = (x, y, z) => new THREE.Vector3(x, y, z);
const mat = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.7, ...extra });
const steel = mat(0x8a9099, { metalness: 0.6, roughness: 0.4 });
const darkSteel = mat(0x30343a, { metalness: 0.5, roughness: 0.5 });
const concrete = mat(0xb4b0a6, { roughness: 0.9 });
const black = mat(0x111111);

class DemolitionLab extends BaseRoom {
    constructor(canvasWidth, canvasHeight) {
        super(canvasWidth, canvasHeight);
        this.wallChunks = [];
        this.materials = [];
        this.exitDoor = null;
        this.stagedMaterial = null;
        this.chainedMaterial = null;
        this.chainLength = DEFAULT_CHAIN_LENGTH;
        this.swingAngle = 0;
        this.build();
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

        // Three stacked red wall chunks (bottom, middle, top) with visible horizontal seam strips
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
            const hitbox = this.addStaticBoxCollider(
                0.4,
                WALL_CHUNK_H,
                exD,
                v(EX_X0, homeY, exCz),
                0,
                `wall-chunk-${name}`,
            );

            return {
                name,
                index,
                group,
                hitbox,
                homePos: v(EX_X0, homeY, exCz),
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

        this.player1.enablePhysics(this.physicsEngine);
        this.player2.enablePhysics(this.physicsEngine);

        this.controller = new PlayerController(this.physicsEngine);
        this.controller.acticateImpulsesToDynamicBodies(3);

        // Initialize all interactables queued during build()
        this.initInteractables();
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

    // Handles material staging/swapping onto the loading cradle and crane-proximity chaining or dismounting
    interact(playerName, actionType) {
        const isValidAction =
            (playerName === "player1" && actionType === 0) ||
            (playerName === "player2" && actionType === 1);
        if (!isValidAction) return null;

        const player = playerName === "player1" ? this.player1 : this.player2;
        const inRange = player?.getInRange() ?? [];

        // Stage or swap a material onto the loading station cradle whenever no ball is attached to the crane
        const materialTarget = inRange.find((name) => name.startsWith("material-"));
        if (materialTarget && !this.chainedMaterial) {
            const entry = this.materials.find((m) => `material-${m.name}` === materialTarget);
            if (entry && entry !== this.stagedMaterial) {
                if (this.stagedMaterial) {
                    this.stagedMaterial.cube.visible = true;
                }
                this.stagedMaterial = entry;
                entry.cube.visible = false;
                this.#updateCraneRig();
            }
            return null;
        }

        // Attach a staged ball onto the hook or dismount an attached ball back onto the loading cradle
        if (inRange.includes("loading-station")) {
            const craneAtLoader = Math.abs(this.crane.position.x - CRANE_HOME_X) <= CRANE_LOAD_TOLERANCE;
            if (!craneAtLoader) return null;

            if (this.stagedMaterial && !this.chainedMaterial) {
                this.chainedMaterial = this.stagedMaterial;
                this.stagedMaterial = null;
                this.#updateCraneRig();
            } else if (this.chainedMaterial) {
                this.stagedMaterial = this.chainedMaterial;
                this.chainedMaterial = null;
                this.#updateCraneRig();
            }
            return null;
        }

        return null;
    }

    // Updates dynamic crane chain visuals each frame
    animate(elapsedTime, deltaTime, inputs) {
        this.#updateCraneRig();

        // Temporary debug wireframe in animate() — shows all active Rapier colliders in this.world
        if (this.physicsEngine?.world) {
            if (!this.debugLines) {
                this.debugLines = new THREE.LineSegments(
                    new THREE.BufferGeometry(),
                    new THREE.LineBasicMaterial({ vertexColors: true })
                );
                this.scene.add(this.debugLines);
            }

            const { vertices, colors } = this.physicsEngine.world.debugRender();
            this.debugLines.geometry.setAttribute("position", new THREE.BufferAttribute(vertices, 3));
            this.debugLines.geometry.setAttribute("color", new THREE.BufferAttribute(colors, 4));
        }
    }
}

export default DemolitionLab;