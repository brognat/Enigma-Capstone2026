import * as THREE from 'three';
import { addMazeStyleDoor } from "./Door.js";
import Player from '../game/core/Player';
import PlayerController from '../game/core/PlayerController';
import BaseRoom from "./BaseRoom";
import { logger } from '../website/Logger';

const ROOM_W = 20, ROOM_D = 16, WALL_H = 5;
const INNER_H = 2.5; // maze walls are lower than the outer walls so the camera can see the paths
const HALL_W = 4, HALL_H = 4, HALL_LEN = 8;
const CELL = 2; // world size of one maze grid cell
const BACK_Z = -ROOM_D / 2;
const DOOR_COOP_WINDOW_SEC = 2; // seconds both players have to interact with the same door

const v = (x, y, z) => new THREE.Vector3(x, y, z);

// Maze walls as segments on a grid (gx, gz) grid coords -> world x = -ROOM_W/2 + gx*CELL, z = BACK_Z + gz*CELL
// gz 0 is the back wall, gz 8 is the open front edge
const gridX = (gx) => -ROOM_W / 2 + gx * CELL;
const gridZ = (gz) => BACK_Z + gz * CELL;

class Maze extends BaseRoom {
    constructor(canvasWidth, canvasHeight) {
        super(canvasWidth, canvasHeight);
        this.doors = [];
        this.canEnterRoom = () => true;
        this.onEnterRoom = () => {};
        this.onDoorStatus = () => {};
        this.transitioning = false;
        this.doorMap = new Map();
        this.build();
    }

    build() {
        this.#setUpCameraAndLights();
        this.#setUpStructure();
        this.#setUpExitsAndHallways();
        this.#setUpMazeWalls();
        this.setUpPlayers();
        this.loadStoneTextures();
    }

    #setUpCameraAndLights() {
        // Override BaseRoom default camera angle
        // Fixed camera at the front of the room, raised and tilted downward to overlook the maze.
        this.camera.fov = 55;
        this.camera.far = 200;
        this.camera.position.set(0, 13, ROOM_D / 2 + 9);
        this.camera.lookAt(0, 0, -3);
        this.camera.updateProjectionMatrix();

        this.scene.add(new THREE.AmbientLight(0xffffff, 0.45));

        const sun = new THREE.DirectionalLight(0xffffff, 1.2);
        sun.position.set(6, 14, 10);
        sun.castShadow = true;
        Object.assign(sun.shadow.camera, { left: -15, right: 15, top: 15, bottom: -25 });
        sun.shadow.mapSize.set(2048, 2048);
        sun.shadow.bias = -0.0005;
        this.scene.add(sun);
    }

    #setUpStructure() {
        // Room floor and side walls (front wall omitted so the camera can see in).
        this.#plane(ROOM_W, ROOM_D, v(0, 0, 0), 0, -Math.PI / 2, false, this.createStoneMaterial(ROOM_W, ROOM_D, "floor"));
        this.#plane(ROOM_D, WALL_H, v(-ROOM_W / 2, WALL_H / 2, 0), Math.PI / 2);
        this.#plane(ROOM_D, WALL_H, v(ROOM_W / 2, WALL_H / 2, 0), -Math.PI / 2);

        // Front camera-side boundary
        this.addStaticBoxCollider(ROOM_W, WALL_H, 0.3, v(0, WALL_H / 2, ROOM_D / 2), 0, "front-wall-collider");
    }

    #setUpExitsAndHallways() {
        // Four exits in the back wall ordered left-to-right; each hallway gets its own light color and target room.
        const gapW = (ROOM_W - 4 * HALL_W) / 5;
        const exits = [
            { x: -ROOM_W / 2 + gapW + HALL_W / 2, color: 0xff3344, room: "climate", slug: "climate" },
            { x: -ROOM_W / 2 + gapW * 2 + HALL_W * 1.5, color: 0xffc928, room: "demolition", slug: "demolition" },
            { x: -ROOM_W / 2 + gapW * 3 + HALL_W * 2.5, color: 0x20d8ff, room: "resonance", slug: "resonance" },
            { x: -ROOM_W / 2 + gapW * 4 + HALL_W * 3.5, color: 0xc13cff, room: "river", slug: "river" },
        ];
        // Back wall sections between the exits and along both sides.
        for (let i = 0; i <= exits.length; i++) {
            const gapX = -ROOM_W / 2 + gapW / 2 + i * (HALL_W + gapW);
            this.#plane(gapW, WALL_H, v(gapX, WALL_H / 2, BACK_Z));
        }

        // Hallways: floor, side walls, back wall
        const hallMidZ = BACK_Z - HALL_LEN / 2;
        const hallBackZ = BACK_Z - HALL_LEN;


        for (const { x, color, room } of exits) {
            this.#plane(HALL_W, WALL_H - HALL_H, v(x, HALL_H + (WALL_H - HALL_H) / 2, BACK_Z));
            this.#plane(HALL_W, HALL_LEN, v(x, 0, hallMidZ), 0, -Math.PI / 2, false, this.createStoneMaterial(HALL_W, HALL_LEN, "floor"));
            this.#plane(HALL_LEN, HALL_H, v(x - HALL_W / 2, HALL_H / 2, hallMidZ), Math.PI / 2);
            this.#plane(HALL_LEN, HALL_H, v(x + HALL_W / 2, HALL_H / 2, hallMidZ), -Math.PI / 2);
            this.#plane(0.5, HALL_H, v(x - 1.75, HALL_H / 2, hallBackZ));
            this.#plane(0.5, HALL_H, v(x + 1.75, HALL_H / 2, hallBackZ));
            const door = this.#addHallDoor(x, hallBackZ, room);

            const hallLight = new THREE.PointLight(color, 30, 20);
            hallLight.position.set(x, 3, BACK_Z - HALL_LEN + 2);
            this.scene.add(hallLight);
            door.light = hallLight;
        }
    }

    #plane(w, h, pos, rotY = 0, rotX = 0, castShadow = false, material = this.createStoneMaterial(w, h)) {
        const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), material);
        mesh.position.copy(pos);
        mesh.rotation.set(rotX, rotY, 0);
        mesh.receiveShadow = true;
        mesh.castShadow = castShadow;
        mesh.userData.physics = { mass: 0, restitution: 0 };
        this.scene.add(mesh);
    }

    #addHallDoor(x, z, room) {
        const doorWidth = 3;
        const doorHeight = HALL_H;
        const panel = addMazeStyleDoor(this.scene, {
            x, y: 0, z, width: doorWidth, height: doorHeight,
        });
        const door = { x, z, room, panel, width: doorWidth, height: doorHeight, collider: null, open: false, completed: false };
        this.doors.push(door);
        return door;
    }

    #mazeWall(gx1, gz1, gx2, gz2) {
        const x1 = gridX(gx1), z1 = gridZ(gz1), x2 = gridX(gx2), z2 = gridZ(gz2);
        const alongX = z1 === z2;
        const len = alongX ? Math.abs(x2 - x1) : Math.abs(z2 - z1);
        this.#plane(len, INNER_H, v((x1 + x2) / 2, INNER_H / 2, (z1 + z2) / 2), alongX ? 0 : Math.PI / 2, 0, true, this.createStoneMaterial(len, INNER_H));
    }

    #setUpMazeWalls() {
        // Walls running left-to-right
        this.#mazeWall(1, 2, 4, 2);
        this.#mazeWall(6, 2, 9, 2);
        this.#mazeWall(0, 4, 3, 4);
        this.#mazeWall(5, 4, 7, 4);
        this.#mazeWall(2, 6, 5, 6);
        this.#mazeWall(7, 6, 10, 6);

        // Walls running front-to-back
        this.#mazeWall(3, 2, 3, 4);
        this.#mazeWall(4, 0, 4, 1);
        this.#mazeWall(6, 0, 6, 1);
        this.#mazeWall(7, 2, 7, 4);
        this.#mazeWall(5, 4, 5, 6);
        this.#mazeWall(8, 4, 8, 6);
        this.#mazeWall(1, 6, 1, 8);
        this.#mazeWall(6, 6, 6, 8);
    }

    setUpPlayers() {
        const geometry = new THREE.CapsuleGeometry(0.3, 1, 8, 8);
        geometry.computeBoundingBox();
        const spawnHeight = -geometry.boundingBox.min.y + 0.1;
        const materialR = new THREE.MeshStandardMaterial({ color: 0xff0000 });
        const materialB = new THREE.MeshStandardMaterial({ color: 0x0000ff });

        const mesh1 = new THREE.Mesh(geometry, materialR);
        mesh1.castShadow = true;
        mesh1.position.set(-3, spawnHeight, 7);
        this.scene.add(mesh1);

        const mesh2 = new THREE.Mesh(geometry, materialB);
        mesh2.castShadow = true;
        mesh2.position.set(5, spawnHeight, 7);
        this.scene.add(mesh2);

        this.setPlayer1(Player.withModel(mesh1, "player1", 0xd93645));
        this.setPlayer2(Player.withModel(mesh2, "player2", 0x287bd1));
    }

    enablePhysics(physicsEngine) {
        this.physicsEngine = physicsEngine;
        this.physicsEngine.addScene(this.scene);
        for (const door of this.doors) {
            door.collider = physicsEngine.world.createCollider(
                physicsEngine.RAPIER.ColliderDesc.cuboid(door.width / 2, door.height / 2, door.height * 0.02),
            );
            if (door.collider) this.#syncDoorCollider(door);
        }
        this.addPlayerBoundary(ROOM_W, WALL_H, 0.2, 0, WALL_H / 2, ROOM_D / 2);

        this.player1.enablePhysics(this.physicsEngine);
        this.player2.enablePhysics(this.physicsEngine);

        this.controller = new PlayerController(this.physicsEngine);
        this.controller.acticateImpulsesToDynamicBodies(3);

        // Make all interactable objects that were waiting on the physics engine interactable
        this.initInteractables();
    }

    #syncDoorCollider(door) {
        if (!door.collider) return;
        door.panel.updateWorldMatrix(true, false);
        const center = new THREE.Vector3(door.width / 2, door.height / 2, 0)
            .applyMatrix4(door.panel.matrixWorld);
        const rotation = new THREE.Quaternion();
        door.panel.getWorldQuaternion(rotation);
        door.collider.setTranslation(center);
        door.collider.setRotation(rotation);
        this.physicsEngine.world.propagateModifiedBodyPositionsToColliders();
        this.physicsEngine.world.updateSceneQueries();
    }

    setCompletedRooms(completedRooms) {
        for (const door of this.doors) {
            door.completed = completedRooms.includes(door.room);
            door.light.visible = !door.completed;
            if (door.completed) {
                door.open = false;
                door.panel.rotation.y = 0;
                if (door.collider) this.#syncDoorCollider(door);
            }
        }
    }

    returnFromRoom(room) {
        const door = this.doors.find(entry => entry.room === room);
        if (!door) throw new Error(`No maze door found for room "${room}".`);

        for (const [index, player] of [this.player1, this.player2].entries()) {
            player.mesh.geometry.computeBoundingBox();
            const height = -player.mesh.geometry.boundingBox.min.y + 0.1;
            player.mesh.position.set(door.x + (index === 0 ? -0.55 : 0.55), height, door.z + 2.5);
            if (player.body) {
                player.body.setTranslation(player.mesh.position, true);
                player.body.setNextKinematicTranslation(player.mesh.position);
            }
        }
        if (this.physicsEngine) {
            this.physicsEngine.world.propagateModifiedBodyPositionsToColliders();
            this.physicsEngine.world.updateSceneQueries();
        }
        this.transitioning = false;
    }

        animate(time, { delta, deltaTime = delta ?? 0 } = {}) {
        if (!this.player1 || !this.player2) return;

        const players = [this.player1, this.player2];

        if (this.transitioning) {
            const playerNearDoor = this.doors.some(door =>
                players.some(({ mesh }) =>
                    Math.abs(mesh.position.x - door.x) < 1.45 &&
                    mesh.position.z < door.z + 1.8 &&
                    mesh.position.z > door.z - 1
                )
            );

            if (playerNearDoor) return;
            this.transitioning = false;
        }

        let doorStatus = null;

        for (const door of this.doors) {
            const nearbyIndex = players.findIndex(({ mesh }) =>
                Math.abs(mesh.position.x - door.x) < 1.45 &&
                mesh.position.z < door.z + 1.8 &&
                mesh.position.z > door.z - 1
            );

            if (nearbyIndex !== -1 && !door.open) {
                const playerName = nearbyIndex === 0
                    ? "player1"
                    : "player2";

                if (door.completed) {
                    doorStatus = "completed";
                } else if (this.canEnterRoom(door.room)) {
                    logger.logAction(playerName, `door_interact_${door.room}`);

                    door.open = true;

                    logger.logAction(playerName, `door_unlocked_${door.room}`);
                } else {
                    doorStatus = "locked";
                }
            }

            if (door.open) {
                door.panel.rotation.y = Math.min(
                    Math.PI / 2,
                    door.panel.rotation.y + deltaTime * 2
                );

                if (door.collider) this.#syncDoorCollider(door);

                const enteringIndex = players.findIndex(({ mesh }) =>
                    Math.abs(mesh.position.x - door.x) < 1 &&
                    mesh.position.z < door.z - 0.15
                );

                if (door.panel.rotation.y >= Math.PI / 2 &&
                    enteringIndex !== -1) {

                    const playerName = enteringIndex === 0
                        ? "player1"
                        : "player2";

                    this.transitioning = true;

                    logger.logAction(playerName, `door_entered_${door.room}`);

                    this.onEnterRoom(door.room);
                    return;
                }
            }
        }

        this.onDoorStatus(doorStatus);
    }
export default Maze;