// 選択肢をボタンで並べた入力欄。selectと同じように value の読み書きと change イベントで扱える。

function markSelected(buttons, isSelected) {
  for (const button of buttons) {
    const selected = isSelected(button);
    button.classList.toggle('active', selected);
    button.setAttribute('aria-pressed', String(selected));
  }
}

// <choice-buttons><button data-value="...">…</button></choice-buttons>
class ChoiceButtons extends HTMLElement {
  #value = '';

  constructor() {
    super();
    this.addEventListener('click', event => {
      const button = event.target.closest('button[data-value]');
      if (!button || button.dataset.value === this.#value) return;
      this.value = button.dataset.value;
      this.dispatchEvent(new Event('change', { bubbles: true }));
    });
  }

  connectedCallback() { this.value = this.#value; }

  get value() { return this.#value; }

  set value(next) {
    this.#value = String(next ?? '');
    markSelected(this.querySelectorAll('button[data-value]'), button => button.dataset.value === this.#value);
  }
}

// パート（例：MAS-G）を、難易度とギター/ベースの2段で選ぶ。ドラムは難易度だけを表示する。
class PartChoice extends HTMLElement {
  #level = 'MAS';
  #side = 'G';

  constructor() {
    super();
    this.addEventListener('click', event => {
      const { level, side } = event.target.closest('button')?.dataset || {};
      const previous = this.value;
      if (level) this.#level = level;
      else if (side) this.#side = side;
      this.#mark();
      if (this.value !== previous) this.dispatchEvent(new Event('change', { bubbles: true }));
    });
  }

  setInstrument(instrument) {
    this.#side = instrument === 'DM' ? 'D' : 'G';
    this.#level = 'MAS';
    const row = (name, items) => `<div class="score-choices">${items.map(([value, label]) =>
      `<button type="button" data-${name}="${value}">${label}</button>`).join('')}</div>`;
    this.innerHTML = row('level', ['BSC', 'ADV', 'EXT', 'MAS'].map(level => [level, level])) +
      (instrument === 'DM' ? '' : row('side', [['G', 'GUITAR'], ['B', 'BASS']]));
    this.#mark();
  }

  #mark() {
    markSelected(this.querySelectorAll('button'), button =>
      button.dataset.level ? button.dataset.level === this.#level : button.dataset.side === this.#side);
  }

  get value() { return `${this.#level}-${this.#side}`; }

  set value(part) {
    const [level, side] = String(part || '').split('-');
    if (!level || !side) return;
    this.#level = level;
    this.#side = side;
    this.#mark();
  }
}

customElements.define('choice-buttons', ChoiceButtons);
customElements.define('part-choice', PartChoice);
