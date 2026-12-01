// First-person Rocketbox arms. A small two-bone IK keeps the wrists attached
// to the moving weapon without baking the character's pose into the camera.
import * as THREE from 'three';

const v = () => new THREE.Vector3();
const q = () => new THREE.Quaternion();

export function createArms(camera, weaponGrip, gltf) {
  if (!gltf) return null;
  const model = gltf.scene;
  let skin;
  model.traverse(o => { if (o.isSkinnedMesh && !skin) skin = o; });
  if (!skin) return null;
  const find = name => skin.skeleton.bones.find(b => b.name === name);
  const sides = ['R', 'L'].map(side => ({
    side,
    upper: find('UpperArm' + side),
    lower: find('LowerArm' + side),
    wrist: find('Wrist' + side),
    middle: find('Middle1' + side),
  }));
  if (sides.some(s => !s.upper || !s.lower || !s.wrist || !s.middle)) return null;

  // The source faces +Z; put the shoulders just below the camera and turn
  // the body toward the weapon (the camera looks down -Z).
  model.rotation.y = Math.PI;
  model.position.set(0, -0.25, 0.025);
  camera.add(model);
  model.updateWorldMatrix(true, true);
  for (const s of sides) {
    const shoulder = s.upper.getWorldPosition(v());
    const elbow = s.lower.getWorldPosition(v());
    const wrist = s.wrist.getWorldPosition(v());
    s.upperLength = shoulder.distanceTo(elbow);
    s.lowerLength = elbow.distanceTo(wrist);
    s.upperRest = s.upper.quaternion.clone();
    s.lowerRest = s.lower.quaternion.clone();
    s.wristRest = s.wrist.quaternion.clone();
  }
  skin.frustumCulled = false;
  model.traverse(o => { if (o.isMesh) { o.castShadow = false; o.receiveShadow = false; } });

  const scratch = { shoulder: v(), elbow: v(), wrist: v(), target: v(), dir: v(), pole: v(), bend: v(), now: v(), wanted: v(), cq: q(), bq: q(), pq: q(), delta: q() };
  function rotateToward(bone, current, desired) {
    const t = scratch;
    t.delta.setFromUnitVectors(current.normalize(), desired.normalize());
    bone.getWorldQuaternion(t.bq);
    bone.parent.getWorldQuaternion(t.pq).invert();
    bone.quaternion.copy(t.pq.multiply(t.delta).multiply(t.bq));
    bone.updateWorldMatrix(false, true);
  }

  function update() {
    camera.updateWorldMatrix(true, true);
    camera.getWorldQuaternion(scratch.cq);
    for (const s of sides) {
      const t = scratch;
      s.upper.quaternion.copy(s.upperRest);
      s.lower.quaternion.copy(s.lowerRest);
      s.wrist.quaternion.copy(s.wristRest);
      s.upper.updateWorldMatrix(true, true);
      s.upper.getWorldPosition(t.shoulder);
      // Anchor positions are in gun space, and therefore follow recoil,
      // cant, stance, and the ADS transition.
      t.target.set(s.side === 'R' ? 0.005 : 0.02, s.side === 'R' ? -0.075 : -0.045, s.side === 'R' ? 0.035 : -0.075);
      weaponGrip.localToWorld(t.target);
      t.dir.subVectors(t.target, t.shoulder);
      const distance = THREE.MathUtils.clamp(t.dir.length(), 0.001, s.upperLength + s.lowerLength - 0.002);
      t.dir.normalize();
      t.pole.set(s.side === 'R' ? 0.7 : -0.7, -1, 0.15).applyQuaternion(t.cq);
      t.bend.copy(t.pole).addScaledVector(t.dir, -t.pole.dot(t.dir)).normalize();
      const along = (s.upperLength ** 2 - s.lowerLength ** 2 + distance ** 2) / (2 * distance);
      const height = Math.sqrt(Math.max(0, s.upperLength ** 2 - along ** 2));
      t.elbow.copy(t.shoulder).addScaledVector(t.dir, along).addScaledVector(t.bend, height);
      s.lower.getWorldPosition(t.now);
      rotateToward(s.upper, t.now.sub(t.shoulder), t.wanted.subVectors(t.elbow, t.shoulder));
      s.lower.getWorldPosition(t.elbow);
      s.wrist.getWorldPosition(t.now);
      rotateToward(s.lower, t.now.sub(t.elbow), t.wanted.subVectors(t.target, t.elbow));
      // Align the hand with the direction of the barrel.
      s.wrist.getWorldPosition(t.wrist);
      s.middle.getWorldPosition(t.now);
      t.wanted.set(0, 0, -1).applyQuaternion(t.cq);
      rotateToward(s.wrist, t.now.sub(t.wrist), t.wanted);
    }
  }
  update();
  return { update, model };
}
