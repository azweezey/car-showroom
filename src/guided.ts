// Guided 3-step flow: 1 Build yours -> 2 Sit inside -> 3 Save your build.
// The bar is only a guide: every free-explore control keeps working, steps can be jumped to
// directly, and the bar can be collapsed.
export type Step = 1 | 2 | 3;

export const STEP_NAMES: Record<Step, string> = { 1: 'Build yours', 2: 'Sit inside', 3: 'Save your build' };

export interface GuidedHooks {
  onStep: (step: Step) => void;   // apply what the step shows (paint studio, cutaway, save modal)
}

export class Guided {
  step: Step = 1;
  collapsed = false;
  private bar = document.getElementById('guide')!;
  private next = document.getElementById('guide-next') as HTMLButtonElement;
  private toggle = document.getElementById('guide-toggle') as HTMLButtonElement;
  private hint = document.getElementById('guide-hint')!;

  constructor(private hooks: GuidedHooks) {
    this.bar.querySelectorAll<HTMLButtonElement>('[data-step]').forEach((b) => {
      b.addEventListener('click', () => this.go(Number(b.dataset.step) as Step));
    });
    this.next.addEventListener('click', () => this.go(this.step === 3 ? 1 : ((this.step + 1) as Step)));
    this.toggle.addEventListener('click', () => this.setCollapsed(!this.collapsed));
  }

  go(step: Step) {
    if (step !== 1 && step !== 2 && step !== 3) return;
    this.step = step;
    this.hooks.onStep(step);
    this.draw();
  }

  setCollapsed(on: boolean) {
    this.collapsed = on;
    this.draw();
  }

  setHint(text: string) { this.hint.textContent = text; this.hint.hidden = !text; }

  draw() {
    this.bar.classList.toggle('collapsed', this.collapsed);
    this.bar.dataset.step = String(this.step);
    this.bar.querySelectorAll<HTMLButtonElement>('[data-step]').forEach((b) => {
      const n = Number(b.dataset.step);
      b.classList.toggle('current', n === this.step);
      b.classList.toggle('done', n < this.step);
      b.setAttribute('aria-current', n === this.step ? 'step' : 'false');
    });
    this.next.textContent = this.step === 1 ? 'Next: Sit inside →' : this.step === 2 ? 'Next: Save your build →' : 'Start over';
    this.toggle.textContent = this.collapsed ? 'guide' : 'hide';
    this.toggle.setAttribute('aria-expanded', String(!this.collapsed));
    document.body.classList.toggle('guide-collapsed', this.collapsed);
    document.body.dataset.step = String(this.step);
  }
}
