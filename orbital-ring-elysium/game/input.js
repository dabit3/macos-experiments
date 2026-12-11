export class Controls {
  constructor(canvas, dial, start, ready) {
    this.canvas = canvas;
    this.keys = new Set();
    this.queued = new Set();
    this.stick = [0, 0];
    this.point = null;
    this.mouseDown = false;
    this.mode = 'mouse';
    this.padButtons = [];
    this.padVertical = 0;
    const mapping = { Space: 0, KeyQ: 2, KeyE: 3 };
    const navigation = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'KeyA', 'KeyD', 'KeyW', 'KeyS'];
    const touch = () => {
      if (matchMedia('(pointer: coarse)').matches) document.body.classList.add('touch');
    };
    touch();
    addEventListener('pointerdown', event => {
      if (event.pointerType === 'touch') {
        this.mode = 'touch';
        document.body.classList.add('touch');
      }
    }, {capture: true});
    addEventListener('keydown', event => {
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      const abilityButton = event.target.matches?.('[data-ability]');
      if (abilityButton && event.code === 'Enter') {
        event.preventDefault();
        return;
      }
      if (event.code === 'Enter' && !event.repeat && !event.target.matches?.('button') && ready()) { start(); return; }
      if (mapping[event.code] === undefined && !navigation.includes(event.code)) return;
      if (!abilityButton && event.target.matches?.('button') && event.code === 'Space') return;
      event.preventDefault();
      this.keys.add(event.code);
      if (!event.repeat && mapping[event.code] !== undefined) this.queued.add(mapping[event.code]);
    });
    addEventListener('keyup', event => this.keys.delete(event.code));
    addEventListener('blur', () => this.reset());
    const mouse = event => {
      if (event.pointerType !== 'mouse' && event.pointerType !== 'pen') return;
      this.mode = 'mouse';
      this.point = [event.clientX, event.clientY];
    };
    canvas.addEventListener('pointermove', mouse);
    canvas.addEventListener('pointerdown', event => {
      mouse(event);
      if (event.button === 0 && this.mode === 'mouse') {
        this.mouseDown = true;
        this.queued.add(1);
      }
    });
    const release = () => { this.mouseDown = false; };
    addEventListener('pointerup', release);
    addEventListener('pointercancel', release);
    canvas.addEventListener('contextmenu', event => event.preventDefault());
    let active = null;
    const stickDot = dial.querySelector('span');
    const move = event => {
      if (event.pointerId !== active) return;
      const rect = dial.getBoundingClientRect();
      const x = (event.clientX - rect.left - rect.width / 2) / 30;
      const y = (event.clientY - rect.top - rect.height / 2) / 30;
      const magnitude = Math.max(1, Math.hypot(x, y));
      this.stick = [x / magnitude, y / magnitude];
      stickDot.style.transform = 'translate(' + (this.stick[0] * 25) + 'px,' + (this.stick[1] * 25) + 'px)';
    };
    dial.addEventListener('pointerdown', event => {
      if (active !== null) return;
      active = event.pointerId;
      this.mode = 'touch';
      dial.setPointerCapture(active);
      move(event);
    });
    dial.addEventListener('pointermove', move);
    dial.addEventListener('lostpointercapture', event => {
      if (active !== event.pointerId) return;
      active = null;
      this.stick = [0, 0];
      stickDot.style.transform = '';
    });
    for (const button of document.querySelectorAll('[data-ability]')) {
      button.addEventListener('click', () => {
        this.queued.add(Number(button.dataset.ability));
        button.blur();
      });
    }
  }

  reset() {
    this.keys.clear();
    this.queued.clear();
    this.mouseDown = false;
    this.stick = [0, 0];
  }

  poll(view, hero) {
    const k = this.keys;
    let x = Number(k.has('KeyD') || k.has('ArrowRight')) - Number(k.has('KeyA') || k.has('ArrowLeft')) + this.stick[0];
    let y = Number(k.has('KeyS') || k.has('ArrowDown')) - Number(k.has('KeyW') || k.has('ArrowUp')) + this.stick[1];
    const actions = new Set(this.queued);
    this.queued.clear();
    if (this.mouseDown) actions.add(1);
    let aim = null, padStart = false, padConfirm = false, padBack = false, padMove = 0;
    const pad = Array.from(navigator.getGamepads?.() || []).find(Boolean);
    if (pad) {
      const axis = i => Math.abs(pad.axes[i] || 0) > .18 ? pad.axes[i] : 0;
      const pressed = i => !!pad.buttons[i]?.pressed;
      const edge = i => pressed(i) && !this.padButtons[i];
      const px = axis(0), py = axis(1), ax = axis(2), ay = axis(3);
      if (Math.hypot(px, py, ax, ay) > .10 || [0, 1, 2, 3, 4, 5, 7, 9].some(pressed)) this.mode = 'gamepad';
      x += px;
      y += py;
      if (hero && Math.hypot(ax, ay) > .12) aim = {x: hero.x + ax * 240, y: hero.y + ay * 240};
      if (edge(0)) actions.add(0);
      if (pressed(7) || pressed(2)) actions.add(1);
      if (edge(4) || edge(1)) actions.add(2);
      if (edge(5) || edge(3)) actions.add(3);
      const vertical = pressed(12) || py < -.5 ? -1 : pressed(13) || py > .5 ? 1 : 0;
      if (vertical !== this.padVertical) padMove = vertical;
      this.padVertical = vertical;
      padStart = edge(9);
      padConfirm = edge(0);
      padBack = edge(1);
      this.padButtons = pad.buttons.map(button => button.pressed);
    } else {
      this.padButtons = [];
      this.padVertical = 0;
    }
    if (this.mode === 'mouse' && this.point && view) {
      const rect = this.canvas.getBoundingClientRect();
      aim = {x: view.x + (this.point[0] - rect.left) * view.width / rect.width,
        y: view.y + (this.point[1] - rect.top) * view.height / rect.height};
    }
    return {x, y, actions, aim, padStart, padConfirm, padBack, padMove};
  }
}
