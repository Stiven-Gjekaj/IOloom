import type { SfcActionAssociation, SfcBranchType, SfcChart, SfcElement } from '../../schema'

/** Builds a chart for a test. Each element goes 80 px below the one before it. */
export class ChartBuilder {
  private readonly elements: SfcElement[] = []
  private readonly links: SfcChart['links'] = []
  private readonly actions: SfcChart['actions'] = []
  private next = 0

  constructor(private readonly name: string) {}

  private id(prefix: string): string {
    this.next += 1
    return `${prefix}${this.next}`
  }

  private position() {
    return { x: 0, y: this.elements.length * 80 }
  }

  step(name: string, options: { initial?: boolean; actions?: Omit<SfcActionAssociation, 'id'>[] } = {}): string {
    const id = this.id('s')
    this.elements.push({
      id,
      type: 'step',
      name,
      initial: options.initial ?? false,
      position: this.position(),
      actions: (options.actions ?? []).map((action, index) => ({ id: `${id}-a${index}`, ...action })),
    })
    return id
  }

  transition(condition: string): string {
    const id = this.id('t')
    this.elements.push({ id, type: 'transition', condition, position: this.position() })
    return id
  }

  jump(target: string): string {
    const id = this.id('j')
    this.elements.push({ id, type: 'jump', target, position: this.position() })
    return id
  }

  branch(type: SfcBranchType, branches = 2): string {
    const id = this.id('b')
    this.elements.push({ id, type, branches, position: this.position() })
    return id
  }

  action(name: string, body: string): this {
    this.actions.push({ id: this.id('act'), name, body })
    return this
  }

  link(source: string, target: string, sourceHandle = 'out', targetHandle = 'in'): this {
    this.links.push({ id: this.id('l'), source, sourceHandle, target, targetHandle })
    return this
  }

  /** Link the elements one after the other, through `out` and `in`. */
  chain(...ids: string[]): this {
    for (let i = 1; i < ids.length; i++) this.link(ids[i - 1], ids[i])
    return this
  }

  build(): SfcChart {
    return { name: this.name, elements: [...this.elements], links: [...this.links], actions: [...this.actions] }
  }
}

/** The door exercise of the class (SFC_Ushtrimi1): open the door, wait 60 s, close it. */
export function doorChart(name = 'Door'): SfcChart {
  const b = new ChartBuilder(name)
  const init = b.step('Init', { initial: true })
  const t1 = b.transition('X0 AND NOT LS1')
  const hap = b.step('Hap', {
    actions: [
      { qualifier: 'N', name: 'Q_Hap' },
      { qualifier: 'D', name: 'T1_Q', duration: 'T#60s' },
    ],
  })
  const t2 = b.transition('NOT X1 AND T1_Q')
  const mbyll = b.step('Mbyll', { actions: [{ qualifier: 'N', name: 'Q_Mbyll' }] })
  const t3 = b.transition('LS2')
  const back = b.jump('Init')
  b.chain(init, t1, hap, t2, mbyll, t3, back)
  return b.build()
}
