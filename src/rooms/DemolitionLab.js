import * as THREE from 'three';
import Player from "../game/core/Player.js";
import PlayerController from "../game/core/PlayerController.js";
import BaseRoom from "./BaseRoom.js";
import DemolitionPuzzle from "./DemolitionPuzzle.js";
import { addMazeStyleDoor } from "./Door.js";

const ROOM_W = 26, ROOM_D = 16, WALL_H = 6;
const FLOOR_TILE_H = 1.5;
const BACK_Z = -ROOM_D / 2;
const RAIL_Y = 4, RAIL_Z = -3.5;

const v = (x, y, z) => new THREE.Vector3(x, y, z);
const mat = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.7, ...extra });
const steel = mat(0x8a9099, { metalness: 0.6, roughness: 0.4 });
const darkSteel = mat(0x30343a, { metalness: 0.5, roughness: 0.5 });
const concrete = mat(0xb4b0a6, { roughness: 0.9 });
const black = mat(0x111111);

class DemolitionLab extends BaseRoom {
    constructor(canvasWidth, canvasHeight) {
        super(canvasWidth, canvasHeight);
        this.build();
        this.puzzle = new DemolitionPuzzle(this);
    }

    build() {
        this.#setUpCameraAndLights();
        this.#setUpStructure();
        this.#setUpRoomObjects();
        this.#setUpExit();
        this.setUpPlayers();
        this.loadStoneTextures({ floorTileHeight: FLOOR_TILE_H });
    }

    #setUpCameraAndLights() {
        // Same fixed, raised camera as the maze and outdoor rooms.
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

    #setUpStructure() {
        // Room floor and walls (front wall omitted so the camera can see in).
        this.#plane(ROOM_W, ROOM_D, v(0, 0, 0), 0, -Math.PI / 2, this.createStoneMaterial(ROOM_W, ROOM_D, "floor"));
        const openingLeft = 10.05, openingRight = 11.95, openingTop = 2.9;
        const leftWidth = openingLeft + ROOM_W / 2;
        const rightWidth = ROOM_W / 2 - openingRight;
        this.#plane(leftWidth, WALL_H, v(-ROOM_W / 2 + leftWidth / 2, WALL_H / 2, BACK_Z)).userData.demolitionStructure = true;
        this.#plane(rightWidth, WALL_H, v(openingRight + rightWidth / 2, WALL_H / 2, BACK_Z)).userData.demolitionStructure = true;
        this.#plane(openingRight - openingLeft, WALL_H - openingTop,
            v((openingLeft + openingRight) / 2, (WALL_H + openingTop) / 2, BACK_Z)).userData.demolitionStructure = true;
        this.#plane(openingRight - openingLeft, 0.4,
            v((openingLeft + openingRight) / 2, 0.2, BACK_Z)).userData.demolitionStructure = true;
        this.#plane(ROOM_D, WALL_H, v(-ROOM_W / 2, WALL_H / 2, 0), Math.PI / 2).userData.demolitionStructure = true;
        this.#plane(ROOM_D, WALL_H, v(ROOM_W / 2, WALL_H / 2, 0), -Math.PI / 2).userData.demolitionStructure = true;
        this.addStaticBoxCollider(ROOM_W, WALL_H, 0.3, v(0, WALL_H / 2, ROOM_D / 2), 0, "front-wall-collider");
    }

    #setUpRoomObjects() {
        // Rail: a single beam spanning the room, with mounting blocks on each side wall.
        this.#box(ROOM_W, 0.3, 0.3, v(0, RAIL_Y, RAIL_Z), darkSteel);
        for (const x of [-ROOM_W / 2 + 0.3, ROOM_W / 2 - 0.3]) {
            this.#box(0.4, 0.5, 0.6, v(x, RAIL_Y, RAIL_Z), steel);
        }

        // Crane: a small body riding on the single rail, with a hoist and wrecking ball.
        const CRANE_X = -9;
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
        this.crane.position.x = CRANE_X;
        this.boom = this.#box(0.2, 0.2, 1, v(CRANE_X, RAIL_Y - 0.95, craneZ), steel);
        this.boom.userData.noPlayerCollision = true;
        delete this.boom.userData.physics;

        const BALL_R = 0.5, BALL_Y = 1.2;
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
        this.ball = new THREE.Mesh(new THREE.SphereGeometry(BALL_R, 32, 24), mat(0x2a2a2e, { metalness: 0.7, roughness: 0.35 }));
        this.ball.position.set(CRANE_X, BALL_Y, craneZ);
        this.ball.castShadow = true;
        this.ball.userData.noPlayerCollision = true;
        this.scene.add(this.ball);

        // Crane controller: a small console on legs with a blue screen, next to the crane.
        const CTRL_X = -5.5, CTRL_Z = 0.5;
        this.controlPosition = v(CTRL_X, 0, CTRL_Z);
        this.#box(1.1, 0.6, 0.7, v(CTRL_X, 1.1, CTRL_Z), mat(0xdcdcdc));
        const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 0.3), new THREE.MeshStandardMaterial({ color: 0x3b82f6, emissive: 0x1d4ed8, emissiveIntensity: 0.6 }));
        screen.rotation.x = -Math.PI / 2;
        screen.position.set(CTRL_X, 1.41, CTRL_Z);
        this.scene.add(screen);
        for (const dx of [-0.4, 0.4]) {
            for (const dz of [-0.25, 0.25]) {
                this.#box(0.08, 0.8, 0.08, v(CTRL_X + dx, 0.4, CTRL_Z + dz), darkSteel);
            }
        }

        // Three chains of different lengths sit on the ball table.
        this.ropeTablePosition = v(CRANE_X, 0, RAIL_Z);
        this.ropeTable = this.#box(3.2, 0.2, 1.8, v(CRANE_X, 0.9, RAIL_Z), steel);
        for (const dx of [-1.4, 1.4]) {
            for (const dz of [-0.7, 0.7]) {
                this.#box(0.18, 0.8, 0.18, v(CRANE_X + dx, 0.4, RAIL_Z + dz), darkSteel);
            }
        }
        this.ropeChoices = [0, 1, 2].map((i) => {
            const group = new THREE.Group();
            group.position.set(CRANE_X + (i - 1) * 1.05, 1, RAIL_Z + 0.66);
            group.userData.noPlayerCollision = true;
            const count = 3 + i * 2;
            for (let j = 0; j < count; j++) {
                const link = new THREE.Mesh(linkGeometry, chainMaterial);
                link.position.set((j - (count - 1) / 2) * 0.12, j % 2 ? 0.03 : 0.1, 0);
                link.rotation.x = j % 2 ? Math.PI / 2 : 0;
                link.castShadow = true;
                group.add(link);
            }
            this.scene.add(group);
            return group;
        });
        this.scanner = this.#box(1.4, 0.4, 1.4, v(-5.3, 0.2, 3.5), concrete);

        // Materials table.
        const TABLE_X = 5, TABLE_Z = 3.5;
        this.#box(5, 0.2, 2, v(TABLE_X, 1, TABLE_Z), mat(0x7a5230));
        for (const dx of [-2.3, 2.3]) {
            for (const dz of [-0.8, 0.8]) {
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
            const x = TABLE_X - 1.8 + i * 1.2;
            const cube = this.#box(0.8, 0.8, 0.8, v(x, 1.5, TABLE_Z), material);
            delete cube.userData.physics;
            this.materials.push({
                name: materialNames[i].toLowerCase(), material, cube,
                home: cube.position.clone(), heldBy: null,
            });

            const labelCanvas = document.createElement("canvas");
            labelCanvas.width = 256;
            labelCanvas.height = 72;
            const context = labelCanvas.getContext("2d");
            context.fillStyle = "rgba(25, 30, 36, 0.9)";
            context.fillRect(0, 0, labelCanvas.width, labelCanvas.height);
            context.fillStyle = "#ffffff";
            context.font = "bold 38px sans-serif";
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

    #setUpExit() {
        // Exit: a raised, open-topped enclosure on the right behind a breakable red wall.
        const EX_X0 = 6, EX_X1 = ROOM_W / 2, EX_Z0 = BACK_Z, EX_Z1 = -1.5, EX_H = 2.4;
        const exW = EX_X1 - EX_X0, exD = EX_Z1 - EX_Z0, exCx = (EX_X0 + EX_X1) / 2, exCz = (EX_Z0 + EX_Z1) / 2;
        this.exitPlatform = this.#box(exW, 0.4, exD, v(exCx, 0.2, exCz), this.createStoneMaterial(exW, exD, "floor"));
        this.structureWall = this.#box(exW, 1.2, 0.3, v(exCx, 1, EX_Z1), this.createStoneMaterial(exW, 1.2));
        this.structureWall.userData.demolitionStructure = true;
        this.redWall = [
            this.#box(0.3, EX_H, exD, v(EX_X0, EX_H / 2 + 0.4, exCz), mat(0xd9444a, { transparent: true, opacity: 0.85 })),
            this.#box(0.5, EX_H + 0.2, exD + 0.2, v(EX_X0 - 0.05, EX_H / 2 + 0.4, exCz), mat(0x8c1d22, { transparent: true, opacity: 0.35 })),
        ];
        for (const wall of this.redWall) delete wall.userData.physics;

        const doorX = exCx + 1.5;
        this.exitDoorPosition = v(doorX, 0.4, EX_Z0 + 0.2);
        this.exitDoor = addMazeStyleDoor(this.scene, {
            x: doorX,
            y: 0.4,
            z: EX_Z0 + 0.2,
            width: 1.6,
            height: 2.2,
        });
    }

    #plane(w, h, pos, rotY = 0, rotX = 0, material = this.createStoneMaterial(w, h)) {
        const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), material);
        mesh.position.copy(pos);
        mesh.rotation.set(rotX, rotY, 0);
        mesh.receiveShadow = true;
        if (rotX === 0) mesh.userData.playerWall = true;
        this.scene.add(mesh);
        mesh.userData.physics = { mass: 0, restitution: 0 }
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

    setUpPlayers() {
        // TODO need to set up player spawn for this room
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
        this.addPlayerBoundary(ROOM_W, WALL_H, 0.2, 0, WALL_H / 2, ROOM_D / 2);
        this.exitBarrier = physicsEngine.world.createCollider(
            physicsEngine.RAPIER.ColliderDesc.cuboid(1.9 / 2, WALL_H / 2, 0.2 / 2)
                .setTranslation(this.exitDoorPosition.x, WALL_H / 2, BACK_Z - 0.2),
        );

        this.player1.enablePhysics(this.physicsEngine);
        this.player2.enablePhysics(this.physicsEngine);

        this.controller = new PlayerController(this.physicsEngine);
        this.controller.acticateImpulsesToDynamicBodies(3);
        this.controller.characterController.enableAutostep(0.5, 0.3, false);
        this.controller.characterController.enableSnapToGround(0.5);
        this.controller.verticalSpeed = -3;

        // Make all intercatble objects that were waiting on the physics engine interactable
        this.initInteractables();
        this.puzzle.enablePhysics(physicsEngine);
    }

    handleKeyDown(event) {
        if (event.repeat) return;
        const player = event.code === "KeyE" ? this.player1 :
            event.code === "KeyM" ? this.player2 : null;
        if (!player) return;
        event.preventDefault();
        this.puzzle.interact(player);
    }

    movePlayers(delta, movements) {
        const operator = this.puzzle.operator;
        let direction = 0;
        if (operator === this.player1) {
            direction = movements.movement1.right;
        } else if (operator === this.player2) {
            direction = movements.movement2.right;
        }
        this.puzzle.moveCrane(delta, direction);
        super.movePlayers(delta, {
            movement1: operator === this.player1 ? { forward: 0, right: 0 } : movements.movement1,
            movement2: operator === this.player2 ? { forward: 0, right: 0 } : movements.movement2,
        });
    }

    animate(time, { delta = 0 } = {}) {
        this.puzzle.update(delta);
    }
}

export default DemolitionLab;