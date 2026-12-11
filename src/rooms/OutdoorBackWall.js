import * as THREE from "three";

const DOOR_W = 3;
const DOOR_H = 4;

export function addOutdoorBackWall(
  scene,
  stoneTexture,
  tiledTexture,
  { roomWidth, wallHeight, backZ },
) {
  const sideWidth = (roomWidth - DOOR_W) / 2;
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
  addWall(sideWidth, wallHeight, -(DOOR_W + sideWidth) / 2, wallHeight / 2);
  addWall(sideWidth, wallHeight, (DOOR_W + sideWidth) / 2, wallHeight / 2);
  addWall(DOOR_W, wallHeight - DOOR_H, 0, (wallHeight + DOOR_H) / 2);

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

  const wood = new THREE.MeshStandardMaterial({
    color: 0x654229,
    roughness: 0.85,
  });
  const frame = new THREE.MeshStandardMaterial({
    color: 0x34251a,
    roughness: 0.9,
  });
  const brass = new THREE.MeshStandardMaterial({
    color: 0xc58b36,
    metalness: 0.65,
    roughness: 0.35,
  });
  const doorPiece = (width, height, depth, x, y, z, material) => {
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(width, height, depth),
      material,
    );
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    scene.add(mesh);
    return mesh;
  };

  const doorBacking = doorPiece(DOOR_W, DOOR_H, 0.16, 0, DOOR_H / 2, backZ, frame);
  doorBacking.userData.physics = { mass: 0, restitution: 0 };

  doorPiece(DOOR_W, DOOR_H, 0.16, 0, DOOR_H / 2, backZ, frame);
  for (let i = 0; i < 6; i++) {
    doorPiece(
      0.48,
      DOOR_H - 0.12,
      0.12,
      -1.25 + i * 0.5,
      DOOR_H / 2,
      backZ + 0.1,
      wood,
    );
  }
  doorPiece(0.2, DOOR_H, 0.3, -DOOR_W / 2, DOOR_H / 2, backZ + 0.1, frame);
  doorPiece(0.2, DOOR_H, 0.3, DOOR_W / 2, DOOR_H / 2, backZ + 0.1, frame);
  doorPiece(
    DOOR_W + 0.2,
    0.2,
    0.3,
    0,
    DOOR_H - 0.1,
    backZ + 0.1,
    frame,
  );
  const handle = new THREE.Mesh(
    new THREE.SphereGeometry(0.1, 16, 8),
    brass,
  );
  handle.position.set(1, 1.8, backZ + 0.25);
  handle.castShadow = true;
  handle.receiveShadow = true;
  scene.add(handle);
}
