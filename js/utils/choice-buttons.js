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

const PART_LEVELS = ['BSC', 'ADV', 'EXT', 'MAS'];

// パート（例：MAS-G）を、難易度とギター/ベースの2段で選ぶ。ドラムは難易度だけを表示する。
// setAvailable で曲にあるパートを渡すと、無いものを隠す。選んでいたパートが無い曲では近いパートを選び、
// 有る曲に変わったら元のパート（#wanted）へ戻す。
class PartChoice extends HTMLElement {
  #level = 'MAS';
  #side = 'G';
  #wanted = 'MAS-G';
  #available = null;

  constructor() {
    super();
    this.addEventListener('click', event => {
      const { level, side } = event.target.closest('button')?.dataset || {};
      const previous = this.value;
      if (level) this.#level = level;
      else if (side) this.#side = side;
      // 片方の楽器にしか無い難易度を選んだら、その楽器に切り替える。
      if (level && !this.#has(this.value)) this.#side = this.#side === 'G' ? 'B' : 'G';
      this.#wanted = this.value;
      this.#mark();
      if (this.value !== previous) this.dispatchEvent(new Event('change', { bubbles: true }));
    });
  }

  setInstrument(instrument) {
    this.#side = instrument === 'DM' ? 'D' : 'G';
    this.#level = 'MAS';
    this.#wanted = this.value;
    this.#available = null;
    const row = (name, items) => `<div class="score-choices">${items.map(([value, label]) =>
      `<button type="button" data-${name}="${value}">${label}</button>`).join('')}</div>`;
    this.innerHTML = row('level', PART_LEVELS.map(level => [level, level])) +
      (instrument === 'DM' ? '' : row('side', [['G', 'GUITAR'], ['B', 'BASS']]));
    this.#mark();
  }

  // parts は曲にあるパートの配列。曲が決まっていないときや曲データに無い曲は null で、すべて表示する。
  setAvailable(parts) {
    this.#available = parts?.length ? parts : null;
    this.#select(this.#has(this.#wanted) ? this.#wanted : this.#nearest());
  }

  #has(part) { return !this.#available || this.#available.includes(part); }

  // 同じ楽器を優先し、難易度は下、上の順に近いものを選ぶ。
  #nearest() {
    const [level, side] = this.#wanted.split('-');
    const from = PART_LEVELS.indexOf(level);
    const levels = [...PART_LEVELS.slice(0, from + 1).reverse(), ...PART_LEVELS.slice(from + 1)];
    const ranked = [side, side === 'G' ? 'B' : 'G'].flatMap(s => levels.map(l => `${l}-${s}`));
    return ranked.find(part => this.#has(part)) ?? this.#wanted;
  }

  #select(part) {
    [this.#level, this.#side] = part.split('-');
    this.#mark();
  }

  #mark() {
    for (const button of this.querySelectorAll('button')) {
      const { level, side } = button.dataset;
      button.hidden = level
        ? !['G', 'B', 'D'].some(s => this.#has(`${level}-${s}`))
        : !this.#has(`${this.#level}-${side}`);
    }
    markSelected(this.querySelectorAll('button'), button =>
      button.dataset.level ? button.dataset.level === this.#level : button.dataset.side === this.#side);
  }

  get value() { return `${this.#level}-${this.#side}`; }

  set value(part) {
    const [level, side] = String(part || '').split('-');
    if (!level || !side) return;
    this.#wanted = `${level}-${side}`;
    this.#select(this.#wanted);
  }
}

customElements.define('choice-buttons', ChoiceButtons);
customElements.define('part-choice', PartChoice);
