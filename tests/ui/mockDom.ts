class MockClassList {
  private readonly set = new Set<string>();

  constructor(private readonly owner: MockElement) {}

  syncFromString(value: string): void {
    this.set.clear();
    for (const token of value.split(/\s+/)) {
      if (token.length > 0) this.set.add(token);
    }
  }

  add(...tokens: string[]): void {
    for (const t of tokens) this.set.add(t);
    this.owner._classNameRaw = [...this.set].join(' ');
  }

  remove(...tokens: string[]): void {
    for (const t of tokens) this.set.delete(t);
    this.owner._classNameRaw = [...this.set].join(' ');
  }

  toggle(token: string, force?: boolean): boolean {
    const shouldAdd = force === undefined ? !this.set.has(token) : force;
    if (shouldAdd) this.set.add(token);
    else this.set.delete(token);
    this.owner._classNameRaw = [...this.set].join(' ');
    return shouldAdd;
  }

  contains(token: string): boolean {
    return this.set.has(token);
  }
}

class MockElement {
  tagName: string;
  _classNameRaw = '';
  classList: MockClassList;
  _textContent = '';
  type = '';
  disabled = false;
  style = {
    width: '',
    setProperty(name: string, value: string) { Object.assign(this, { [name]: value }); },
  };
  scope = '';
  colSpan = 1;
  attributes: Record<string, string> = {};
  children: MockElement[] = [];
  listeners: Record<string, Array<(e: unknown) => void>> = {};
  parentElement: MockElement | null = null;
  ownerDocument: MockDocument;
  replaceChildrenCalls = 0;

  constructor(tag: string, doc: MockDocument) {
    this.tagName = tag.toUpperCase();
    this.ownerDocument = doc;
    this.classList = new MockClassList(this);
  }

  get className(): string {
    return this._classNameRaw;
  }

  set className(value: string) {
    this._classNameRaw = value;
    this.classList.syncFromString(value);
  }

  get textContent(): string {
    if (this.children.length === 0) {
      return this._textContent;
    }
    return (
      this._textContent + this.children.map((c) => c.textContent).join('')
    );
  }

  set textContent(value: string) {
    this._textContent = value;
    this.children = [];
  }

  setAttribute(name: string, value: string): void {
    this.attributes[name] = value;
  }

  append(...nodes: MockElement[]): void {
    for (const node of nodes) {
      node.parentElement = this;
      this.children.push(node);
    }
  }

  appendChild(node: MockElement): MockElement {
    node.parentElement = this;
    this.children.push(node);
    return node;
  }

  replaceChildren(...nodes: MockElement[]): void {
    this.replaceChildrenCalls++;
    this.children = [];
    this.append(...nodes);
  }

  addEventListener(type: string, cb: (e: unknown) => void): void {
    this.listeners[type] = this.listeners[type] ?? [];
    this.listeners[type].push(cb);
  }

  /** What the last `focus` call was given. */
  focusOptions: { preventScroll?: boolean } | undefined;

  focus(options?: { preventScroll?: boolean }): void {
    this.focusOptions = options;
    if (!this.disabled) this.ownerDocument.activeElement = this;
  }

  click(): void {
    if (this.disabled) return;
    for (const cb of this.listeners['click'] ?? []) {
      cb({ target: this });
    }
  }

  remove(): void {
    if (this.parentElement) {
      this.parentElement.children = this.parentElement.children.filter(
        (c) => c !== this,
      );
      this.parentElement = null;
    }
  }

  findAll(predicate: (el: MockElement) => boolean): MockElement[] {
    const out: MockElement[] = [];
    if (predicate(this)) out.push(this);
    for (const child of this.children) {
      out.push(...child.findAll(predicate));
    }
    return out;
  }

  findOne(predicate: (el: MockElement) => boolean): MockElement | undefined {
    return this.findAll(predicate)[0];
  }
}

class MockDocument {
  activeElement: MockElement | null = null;

  createElement(tag: string): MockElement {
    return new MockElement(tag, this);
  }
}

export function createContainer(): { doc: MockDocument; container: MockElement } {
  const doc = new MockDocument();
  const container = doc.createElement('div');
  return { doc, container };
}
