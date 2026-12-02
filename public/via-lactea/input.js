// Teclado com ações por borda: cada pressão vale um quadro e é descartada
// ao trocar de estado ou ao perder o foco, para evitar teclas presas.

const KEYS = {
  left: ["KeyA", "ArrowLeft"],
  right: ["KeyD", "ArrowRight"],
  up: ["KeyW", "ArrowUp"],
  down: ["KeyS", "ArrowDown"],
  jump: ["Space"],
  act: ["KeyE"],
  mute: ["KeyM"],
};
const CAPTURED = new Set(Object.values(KEYS).flat());

export function createInput(target = window) {
  const held = new Set();
  const pressed = new Set();
  let listeners = [];

  const actionOf = (code) => Object.keys(KEYS).find((name) => KEYS[name].includes(code));

  target.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (CAPTURED.has(event.code)) event.preventDefault();
    if (event.repeat) return;
    held.add(event.code);
    const action = actionOf(event.code);
    if (action) pressed.add(action);
    for (const fn of listeners) fn(event);
  });
  target.addEventListener("keyup", (event) => held.delete(event.code));
  const releaseAll = () => { held.clear(); pressed.clear(); };
  target.addEventListener("blur", releaseAll);
  document.addEventListener("visibilitychange", () => { if (document.hidden) releaseAll(); });

  return {
    down: (action) => KEYS[action].some((code) => held.has(code)),
    axis: (neg, pos) => (KEYS[pos].some((c) => held.has(c)) ? 1 : 0) - (KEYS[neg].some((c) => held.has(c)) ? 1 : 0),
    pressed: (action) => pressed.has(action),
    consume: (action) => pressed.delete(action),
    /** Descarta pressões pendentes (chamado a cada quadro e em cada troca de estado). */
    flush: () => pressed.clear(),
    releaseAll,
    onKey: (fn) => { listeners.push(fn); },
  };
}
