// A plain three.js picture of any table described as data (see table.js). Every part is a simple
// shape in a flat colour, read straight from the table and the physics every frame. SHIP IT!'s own
// picture (src/view.js) is the same idea with far more work in it: start here and dress it up.
import * as THREE from 'three';

const COLORS = {
  playfield: 0x1b2340,
  wall: 0xc9d1e6,
  sling: 0xff5a6e,
  bumper: 0x3fa9ff,
  bumperTop: 0xffffff,
  drop: 0xffb23f,
  standup: 0x58f08c,
  insertOff: 0x39405e,
  insertOn: 0xffe14a,
  flipper: 0xf4f4f4,
  ball: 0xdfe6f2,
};

// table: the layout; sim: the physics (src/sim.js); rules: { state } with `lanes` for the top lane lights
export function createView(table, sim, rules) {
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  document.body.prepend(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x0b0e1a);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x223, 1.4));
  const sun = new THREE.DirectionalLight(0xffffff, 1.6);
  sun.position.set(-3, -2, 12);
  scene.add(sun);

  // The camera stands below the table (negative y), above it (z up) and looks up the playfield.
  const camera = new THREE.PerspectiveCamera(38, 1, 0.5, 100);
  const cx = (table.left + table.laneRight) / 2;
  function resize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    renderer.setSize(w, h);
    camera.aspect = w / h;
    // a narrow (phone) window steps back so the whole width still fits
    const back = camera.aspect < 0.75 ? 0.75 / camera.aspect : 1;
    camera.position.set(cx, -5.5 * back, 15 * back);
    camera.lookAt(cx, 5.6 + (back - 1) * 3, 0); // and looks a little higher, so the table sits lower in a tall window
    camera.updateProjectionMatrix();
  }
  window.addEventListener('resize', resize);
  resize();

  const mat = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.5, metalness: 0.1, ...extra });
  const add = (geo, material, x, y, z = 0) => {
    const mesh = new THREE.Mesh(geo, material);
    mesh.position.set(x, y, z);
    scene.add(mesh);
    return mesh;
  };

  // the playfield: one flat board under everything
  const width = table.laneRight - table.left + 0.4;
  add(new THREE.BoxGeometry(width, table.top + 0.4, 0.1), mat(COLORS.playfield), cx, table.top / 2, -0.05);

  // walls: a low box along every segment of every polyline
  const wallMat = mat(COLORS.wall);
  function wall(a, b, material = wallMat, height = 0.22, thick = 0.1) {
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const mesh = add(new THREE.BoxGeometry(Math.hypot(dx, dy) + thick, thick, height), material, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2, height / 2);
    mesh.rotation.z = Math.atan2(dy, dx);
    return mesh;
  }
  for (const path of table.walls) for (let i = 0; i < path.length - 1; i++) wall(path[i], path[i + 1]);

  // slingshots: the kicking face in red, lit for a moment when it kicks
  const slings = (table.slings || []).map((s) => ({ side: s.side, mesh: wall(s.a, s.c, mat(COLORS.sling), 0.24, 0.12), flash: 0 }));

  const tune = sim.tune;
  const bumpers = (table.bumpers || []).map((b) => {
    const body = add(new THREE.CylinderGeometry(tune.bumperRadius, tune.bumperRadius, 0.3, 32), mat(COLORS.bumper), b.x, b.y, 0.15);
    body.rotation.x = Math.PI / 2;
    const cap = add(new THREE.CylinderGeometry(tune.bumperRadius * 0.85, tune.bumperRadius * 0.85, 0.05, 32), mat(COLORS.bumperTop, { emissive: COLORS.bumper, emissiveIntensity: 0 }), b.x, b.y, 0.33);
    cap.rotation.x = Math.PI / 2;
    return { id: b.id, cap, flash: 0 };
  });

  // drop targets sink into the playfield while they are down
  const drops = (table.drops || []).map((d) => {
    const mesh = add(new THREE.BoxGeometry(d.hw * 2, d.hh * 2, 0.25), mat(COLORS.drop), d.x, d.y, 0.125);
    mesh.rotation.z = d.angle;
    return mesh;
  });
  for (const t of table.standups || []) add(new THREE.BoxGeometry(t.hw * 2, t.hh * 2, 0.25), mat(COLORS.standup), t.x, t.y, 0.125);

  // round lights set into the playfield: the top lanes light up when the rules say so
  const insert = (x, y) => {
    const mesh = add(new THREE.CircleGeometry(0.09, 24), mat(COLORS.insertOff, { emissive: COLORS.insertOn, emissiveIntensity: 0 }), x, y, 0.005);
    return mesh;
  };
  const laneLights = (table.topLanes || []).map((l) => insert(l.x, l.y));
  for (const l of [...(table.inlanes || []), ...(table.outlanes || [])]) insert(l.x, l.y);

  // flippers: a capsule that turns about its pivot. sim.flippers[side].angle is the angle in radians.
  const flippers = Object.entries(sim.flippers).map(([side, f]) => {
    const length = side === 'upper' ? table.upperFlipper.length : tune.flipperLength;
    const radius = side === 'upper' ? table.upperFlipper.radius : tune.flipperRadius;
    const pivot = new THREE.Group();
    const p = f.body.translation();
    pivot.position.set(p.x, p.y, 0.12);
    const capsule = new THREE.Mesh(new THREE.CapsuleGeometry(radius, length, 6, 16), mat(COLORS.flipper));
    capsule.rotation.z = -Math.PI / 2; // the capsule is built along y; lay it along x, from the pivot outwards
    capsule.position.x = length / 2;
    pivot.add(capsule);
    scene.add(pivot);
    return { f, pivot };
  });

  // the plunger: a rod in the lane that pulls back while Space is held
  const plunger = add(new THREE.BoxGeometry(0.16, 0.5, 0.12), mat(0x9aa3b8), (table.right + table.laneRight) / 2, table.laneFloorY - 0.3, 0.06);

  // balls come and go, so their meshes are kept in a pool
  const ballGeo = new THREE.SphereGeometry(tune.ballRadius, 24, 16);
  const ballMat = mat(COLORS.ball, { metalness: 0.3, roughness: 0.2 });
  const ballMeshes = [];

  // the physics reports what happened; the picture flashes the part that was hit
  function onEvent(ev) {
    if (ev.type === 'bumper') {
      const b = bumpers.find((x) => x.id === ev.id);
      if (b) b.flash = 1;
    } else if (ev.type === 'sling') {
      const s = slings.find((x) => x.side === ev.side);
      if (s) s.flash = 1;
    }
  }

  // charge: how far the plunger is pulled (0..1)
  function render(dt, charge = 0) {
    for (const b of bumpers) {
      b.flash = Math.max(0, b.flash - dt * 6);
      b.cap.material.emissiveIntensity = b.flash * 2;
    }
    for (const s of slings) {
      s.flash = Math.max(0, s.flash - dt * 8);
      s.mesh.material.emissive.setHex(COLORS.sling);
      s.mesh.material.emissiveIntensity = s.flash;
    }
    sim.drops.forEach((d, i) => (drops[i].position.z = d.down ? -0.13 : 0.125));
    laneLights.forEach((mesh, i) => (mesh.material.emissiveIntensity = rules.state.lanes?.[i] ? 1.5 : 0));
    for (const { f, pivot } of flippers) pivot.rotation.z = f.angle;
    plunger.position.y = table.laneFloorY - 0.3 - charge * 0.35;

    while (ballMeshes.length < sim.balls.length) ballMeshes.push(add(ballGeo, ballMat, 0, 0));
    ballMeshes.forEach((mesh, i) => {
      const b = sim.balls[i];
      mesh.visible = !!b;
      if (b) mesh.position.set(b.pos.x, b.pos.y, tune.ballRadius + b.pos.z);
    });
    renderer.render(scene, camera);
  }

  return { canvas: renderer.domElement, onEvent, render };
}
