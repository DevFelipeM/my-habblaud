// Editor do personagem na gaveta do agente: nome e a escolha do sprite. Com um pacote de sprites carregado
// (art/skins.ts), aparece a seção "Sprite do personagem"; sem pacote, fica só o nome. "Salvar" grava o personagem do
// projeto (a sala) no servidor; a escolha do sprite é local (localStorage) e vale na hora. As regras puras (quando
// aparece, rótulos) estão em character-model.ts.
import { NAME_MAX } from '../../../shared/appearance';
import type { AgentInfo } from '../../../shared/types';
import { appearanceFromSeed } from '../art';
import { packCharacters, setSkinChoice, skinChoice, skinPreview } from '../art/skins';
import { AppearanceFields } from './appearance-fields';
import { canEditCharacter } from './character-model';
import type { UiContext } from './context';
import { h, iconButton, setAttr, setHidden, setText } from './dom';
import { ICONS } from './icons';
import { access } from '../net/access';
import { tr } from '../../../shared/i18n';

/** Pixels de tela por pixel do sprite na prévia (3 deixa a maioria dos sprites em 138 px de altura, como o boneco). */
const SPRITE_PREVIEW_MAX = 136;

export class CharacterEditor {
  /** Lápis "Editar personagem", ao lado do nome no topo da gaveta. */
  readonly button: HTMLButtonElement;
  /** Painel do editor (escondido enquanto não está editando). */
  readonly el: HTMLElement;
  private agentId = '';
  private editId = 0;
  private editing = false;
  private busy = false;
  private confirmingReset = false;
  private seed = 0;
  private readonly fields = new AppearanceFields();
  private readonly spritePreview: HTMLCanvasElement;
  private readonly skinBox: HTMLElement;
  private readonly skinOptions: HTMLElement;
  private readonly nameInput: HTMLInputElement;
  private readonly error: HTMLElement;
  private readonly saveBtn: HTMLButtonElement;
  private readonly resetBtn: HTMLButtonElement;

  constructor(private ctx: UiContext) {
    this.button = iconButton(ICONS.pencil, tr('Editar personagem'), () => (this.editing ? this.cancel() : this.start()), 'ui-icon-btn--sm ui-char-edit');
    setAttr(this.button, 'aria-expanded', 'false');
    this.button.hidden = true;

    this.nameInput = h('input', { class: 'ui-char__name', type: 'text', attrs: { maxlength: NAME_MAX, autocomplete: 'off', spellcheck: 'false' } });
    this.spritePreview = h('canvas', { class: 'ui-char__preview', role: 'img', hidden: true, attrs: { 'aria-label': tr('Prévia do personagem') } });
    this.error = h('p', { class: 'ui-char__error', role: 'alert', hidden: true });
    this.saveBtn = h('button', { class: 'ui-btn ui-btn--primary', type: 'button', text: tr('Salvar'), on: { click: () => void this.save() } });
    const cancel = h('button', { class: 'ui-btn', type: 'button', text: tr('Cancelar'), on: { click: () => this.cancel() } });
    this.resetBtn = h('button', { class: 'ui-link-btn ui-char__reset', type: 'button', text: tr('Voltar ao sorteio'), on: { click: () => void this.reset() } });
    this.skinOptions = h('div', { class: 'ui-char__skins', role: 'radiogroup', attrs: { 'aria-label': tr('Sprite do personagem') } });
    this.skinBox = h(
      'fieldset',
      { class: 'ui-char__group ui-char__group--skins', hidden: true },
      h('legend', { text: tr('Sprite do personagem') }),
      this.skinOptions,
      h('p', { class: 'ui-muted ui-small', text: tr('Troca na hora e vale só neste computador: os sprites vêm do pacote local (skins/).') }),
    );
    this.el = h(
      'section',
      { class: 'ui-char', hidden: true, attrs: { 'aria-label': tr('Editar personagem') }, on: { keydown: (ev) => this.onKey(ev) } },
      h(
        'div',
        { class: 'ui-char__top' },
        this.fields.preview,
        this.spritePreview,
        h('div', { class: 'ui-char__head' }, h('label', { class: 'ui-char__label' }, h('span', { text: tr('Nome') }), this.nameInput)),
      ),
      h('p', { class: 'ui-muted ui-small', text: tr('Vale para o projeto: a próxima sessão nesta sala chega com este personagem.') }),
      this.skinBox,
      this.error,
      h('div', { class: 'ui-char__actions' }, this.saveBtn, cancel, this.resetBtn),
    );
  }

  /** Outro agente na gaveta: descarta a edição em andamento. */
  open(id: string): void {
    if (id !== this.agentId) this.close();
    this.agentId = id;
  }

  /** A cada render da gaveta: o lápis só aparece quando dá para editar; o editor fecha se o agente saiu. */
  render(a: AgentInfo, live: boolean): void {
    const store = this.ctx.store;
    const allowed = canEditCharacter(a, {
      live,
      terminal: !!store.snapshot?.meta.terminal,
      local: access().local,
      replaying: store.replaying,
      mock: store.mock,
    });
    setHidden(this.button, !allowed);
    if (this.editing && !allowed) {
      this.close();
      if (!live || a.status === 'offline') this.ctx.announce(tr('O agente saiu do escritório.'));
    }
    if (this.editing && !this.confirmingReset) setHidden(this.resetBtn, !a.custom);
    // O pacote de sprites carrega depois da primeira tela: a gaveta aberta ganha o seletor quando ele chega.
    if (this.editing && !this.skinOptions.childElementCount && packCharacters().length) this.fillSkins();
  }

  private start(): void {
    const a = this.ctx.agent(this.agentId);
    if (!a) return;
    this.editId++;
    this.seed = a.seed;
    this.nameInput.value = a.name;
    this.confirmingReset = false;
    setText(this.resetBtn, tr('Voltar ao sorteio'));
    setHidden(this.resetBtn, !a.custom);
    this.showError(null);
    this.editing = true;
    setHidden(this.el, false);
    setAttr(this.button, 'aria-expanded', 'true');
    this.fields.set({ ...appearanceFromSeed(a.seed, { look: a.look }), ...a.parts });
    this.fillSkins();
    this.paintPreview();
    this.nameInput.focus();
    this.nameInput.select();
  }

  /** A prévia mostra o sprite escolhido; sem escolha, o boneco do personagem. */
  private paintPreview(): void {
    const agent = this.ctx.agent(this.agentId);
    const id = agent ? skinChoice(agent.name) : null;
    const sprite = id ? skinPreview(id, 'stand', 'down') : null;
    setHidden(this.fields.preview, !!sprite);
    setHidden(this.spritePreview, !sprite);
    if (!sprite) return;
    const { canvas } = sprite;
    const k = Math.max(1, Math.floor(SPRITE_PREVIEW_MAX / canvas.height));
    this.spritePreview.width = canvas.width * k;
    this.spritePreview.height = canvas.height * k;
    this.spritePreview.style.width = `${canvas.width * k}px`;
    this.spritePreview.style.height = `${canvas.height * k}px`;
    const ctx = this.spritePreview.getContext('2d');
    if (!ctx) return;
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, this.spritePreview.width, this.spritePreview.height);
    ctx.drawImage(canvas, 0, 0, this.spritePreview.width, this.spritePreview.height);
  }

  /** Os sprites do pacote (art/skins.ts) para escolher; sem pacote carregado, a seção nem aparece. */
  private fillSkins(): void {
    const chars = packCharacters();
    setHidden(this.skinBox, !chars.length);
    if (!chars.length) return;
    const agent = this.ctx.agent(this.agentId);
    if (!agent) return;
    const chosen = skinChoice(agent.name);
    const options: { id: string | null; label: string }[] = [{ id: null, label: tr('Sorteio') }, ...chars];
    this.skinOptions.replaceChildren(
      ...options.map((opt) => {
        const sprite = opt.id ? skinPreview(opt.id, 'stand', 'down') : null;
        const thumb = h('span', { class: 'ui-char__skin-thumb' });
        if (sprite) {
          const canvas = document.createElement('canvas');
          canvas.width = sprite.canvas.width;
          canvas.height = sprite.canvas.height;
          canvas.className = 'ui-char__skin-img';
          canvas.getContext('2d')?.drawImage(sprite.canvas, 0, 0);
          thumb.append(canvas);
        } else {
          thumb.append(h('span', { class: 'ui-char__skin-dice', text: '?' }));
        }
        const checked = opt.id === null ? chosen === null : chosen === opt.id;
        return h(
          'button',
          {
            class: 'ui-char__skin',
            type: 'button',
            title: opt.label,
            role: 'radio',
            attrs: { 'aria-checked': String(checked) },
            on: { click: () => this.chooseSkin(opt.id, opt.label) },
          },
          thumb,
          h('span', { class: 'ui-char__skin-label', text: opt.label }),
        );
      }),
    );
  }

  private chooseSkin(id: string | null, label: string): void {
    const agent = this.ctx.agent(this.agentId);
    if (!agent) return;
    setSkinChoice(agent.name, id);
    this.fillSkins();
    this.paintPreview();
    this.ctx.invalidate();
    this.ctx.announce(id ? tr('Sprite trocado: {0}.', [label]) : tr('O sprite voltou ao sorteio.'));
  }

  /** Fecha o editor e descarta o rascunho (também quando a gaveta fecha ou sai do agente). */
  close(): void {
    if (!this.editing) return;
    this.editing = false;
    this.busy = false;
    this.saveBtn.disabled = false;
    setHidden(this.el, true);
    setAttr(this.button, 'aria-expanded', 'false');
  }

  private cancel(): void {
    this.close();
    this.button.focus();
  }

  private async save(): Promise<void> {
    if (this.busy) return;
    const name = this.nameInput.value.trim();
    if (!name) return this.showError(tr('Dê um nome ao personagem.'));
    const id = this.agentId;
    const editId = this.editId;
    this.busy = true;
    this.saveBtn.disabled = true;
    // Só o nome muda: as peças vão vazias, e a aparência continua a sorteada pela semente.
    const err = await this.ctx.store.saveCharacter(id, { name, seed: this.seed, parts: {} });
    if (!this.editing || this.agentId !== id || this.editId !== editId) return;
    this.busy = false;
    this.saveBtn.disabled = false;
    if (err) return this.showError(err);
    this.close();
    this.button.focus();
    this.ctx.announce(tr('Personagem salvo: {0}.', [name]));
  }

  private async reset(): Promise<void> {
    if (this.busy) return;
    if (!this.confirmingReset) {
      this.confirmingReset = true;
      setText(this.resetBtn, tr('Confirmar: voltar ao sorteio'));
      return;
    }
    const id = this.agentId;
    const editId = this.editId;
    this.busy = true;
    const err = await this.ctx.store.resetCharacter(id);
    if (!this.editing || this.agentId !== id || this.editId !== editId) return;
    this.busy = false;
    if (err) return this.showError(err);
    this.close();
    this.button.focus();
    this.ctx.announce(tr('O personagem voltou ao sorteio.'));
  }

  private showError(message: string | null): void {
    setText(this.error, message ?? '');
    setHidden(this.error, !message);
    if (message) this.nameInput.focus();
  }

  private onKey(ev: KeyboardEvent): void {
    if (ev.key === 'Escape') {
      ev.stopPropagation();
      this.cancel();
    } else if (ev.key === 'Enter' && ev.target === this.nameInput) {
      ev.preventDefault();
      void this.save();
    }
  }
}
