import * as THREE from "three";

export const OUTDOOR_DOOR_WIDTH = 3;
export const OUTDOOR_DOOR_HEIGHT = 4;

export function addOutdoorBackWall(
  scene,
  stoneTexture,
  tiledTexture,
  { roomWidth, wallHeight, backZ, includeDoor = true, hasDoorway = true },
) {
  const addWall = (width, height, x, y) => {
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(width, height),
      new THREE.MeshStandardMaterial({
        map: tiledTexture(stoneTexture, width, height, 2.5),
        roughness: 0.9,
        side: THREE.DoubleSide,
      }),
    );
    mesh.position.set(x, y, backZ);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.userData.physics = { mass: 0, restitution: 0 };
    scene.add(mesh);
  };

  if (hasDoorway) {
    const sideWidth = (roomWidth - OUTDOOR_DOOR_WIDTH) / 2;
    addWall(sideWidth, wallHeight, -(OUTDOOR_DOOR_WIDTH + sideWidth) / 2, wallHeight / 2);
    addWall(sideWidth, wallHeight, (OUTDOOR_DOOR_WIDTH + sideWidth) / 2, wallHeight / 2);
    addWall(OUTDOOR_DOOR_WIDTH, wallHeight - OUTDOOR_DOOR_HEIGHT, 0,
      (wallHeight + OUTDOOR_DOOR_HEIGHT) / 2);
  } else {
    addWall(roomWidth, wallHeight, 0, wallHeight / 2);
  }

  const roofDepth = 4;
  const roofThickness = 0.2;
  const roofAngle = 0.12;
  const roofWidth = roomWidth + 0.4;
  const roofCenterZ = backZ - roofDepth / 2;
  const roofCenterY =
    wallHeight -
    roofThickness / 2 +
    (roofDepth / 2) * Math.sin(roofAngle);
  const roofMaterial = new THREE.MeshStandardMaterial({
    map: tiledTexture(stoneTexture, roofWidth, roofDepth, 2.5),
    roughness: 0.9,
    side: THREE.DoubleSide,
  });
  const roof = new THREE.Mesh(
    new THREE.BoxGeometry(roofWidth, roofThickness, roofDepth),
    roofMaterial,
  );
  roof.position.set(0, roofCenterY, roofCenterZ);
  roof.rotation.x = roofAngle;
  roof.castShadow = true;
  roof.receiveShadow = true;
  scene.add(roof);

  const roofLipHeight = 0.35;
  const roofLipDepth = 0.25;
  const roofLipMaterial = new THREE.MeshStandardMaterial({
    map: tiledTexture(stoneTexture, roofWidth, roofLipHeight, 2.5),
    roughness: 0.9,
  });
  const frontLip = new THREE.Mesh(
    new THREE.BoxGeometry(roofWidth, roofLipHeight, roofLipDepth),
    roofLipMaterial,
  );
  frontLip.position.set(
    0,
    wallHeight + roofLipHeight / 2,
    backZ - roofLipDepth / 2,
  );
  frontLip.castShadow = true;
  frontLip.receiveShadow = true;
  scene.add(frontLip);

  for (const x of [
    -roofWidth / 2 + roofLipDepth / 2,
    roofWidth / 2 - roofLipDepth / 2,
  ]) {
    const sideLip = new THREE.Mesh(
      new THREE.BoxGeometry(roofLipDepth, roofLipHeight, roofDepth),
      new THREE.MeshStandardMaterial({
        map: tiledTexture(stoneTexture, roofLipDepth, roofDepth, 2.5),
        roughness: 0.9,
      }),
    );
    sideLip.position.set(
      x,
      roofCenterY + roofThickness / 2 + roofLipHeight / 2,
      roofCenterZ,
    );
    sideLip.rotation.x = roofAngle;
    sideLip.castShadow = true;
    sideLip.receiveShadow = true;
    scene.add(sideLip);
  }

  if (hasDoorway && includeDoor) {
    const doorWidth = OUTDOOR_DOOR_WIDTH;
    const doorHeight = OUTDOOR_DOOR_HEIGHT;
    const wood = new THREE.MeshStandardMaterial({ color: 0x654229, roughness: 0.85 });
    const frame = new THREE.MeshStandardMaterial({ color: 0x34251a, roughness: 0.9 });
    const brass = new THREE.MeshStandardMaterial({ color: 0xc58b36, metalness: 0.65, roughness: 0.35 });
    const doorPiece = (width, height, depth, x, y, z, material) => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), material);
      mesh.position.set(x, y, z);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      scene.add(mesh);
      return mesh;
    };

    const doorBacking = doorPiece(doorWidth, doorHeight, 0.16, 0, doorHeight / 2, backZ, frame);
    doorBacking.userData.physics = { mass: 0, restitution: 0 };

    doorPiece(doorWidth, doorHeight, 0.16, 0, doorHeight / 2, backZ, frame);
    for (let i = 0; i < 6; i++) {
      doorPiece(0.48, doorHeight - 0.12, 0.12, -1.25 + i * 0.5, doorHeight / 2, backZ + 0.1, wood);
    }
    doorPiece(0.2, doorHeight, 0.3, -doorWidth / 2, doorHeight / 2, backZ + 0.1, frame);
    doorPiece(0.2, doorHeight, 0.3, doorWidth / 2, doorHeight / 2, backZ + 0.1, frame);
    doorPiece(
      doorWidth + 0.2,
      0.2,
      0.3,
      0,
      doorHeight - 0.1,
      backZ + 0.1,
      frame,
    );
    const handle = new THREE.Mesh(new THREE.SphereGeometry(0.1, 16, 8), brass);
    handle.position.set(1, 1.8, backZ + 0.25);
    handle.castShadow = true;
    handle.receiveShadow = true;
    scene.add(handle);
  }
}
