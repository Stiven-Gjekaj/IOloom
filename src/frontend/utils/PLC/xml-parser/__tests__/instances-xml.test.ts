import { parseConfigurationXml } from '../instances-xml'

describe('parseConfigurationXml', () => {
  it('parses a Cyclic task with instances', () => {
    const result = parseConfigurationXml({
      configurations: {
        configuration: {
          resource: {
            task: [
              {
                '@name': 'task0',
                '@priority': '0',
                '@interval': 'T#20ms',
                pouInstance: [{ '@name': 'inst0', '@typeName': 'main' }],
              },
            ],
          },
        },
      },
    })
    expect(result.resource.tasks).toEqual([{ name: 'task0', triggering: 'Cyclic', interval: 'T#20ms', priority: 0 }])
    expect(result.resource.instances).toEqual([{ name: 'inst0', task: 'task0', program: 'main' }])
  })

  it('parses an Interrupt task (no @interval) with empty interval', () => {
    const result = parseConfigurationXml({
      configurations: { configuration: { resource: { task: { '@name': 'irq', '@priority': '1' } } } },
    })
    expect(result.resource.tasks).toEqual([{ name: 'irq', triggering: 'Interrupt', interval: '', priority: 1 }])
  })

  it('parses global variables', () => {
    const result = parseConfigurationXml({
      configurations: {
        configuration: {
          resource: {},
          globalVars: { variable: [{ '@name': 'gvar', type: { BOOL: '' } }] },
        },
      },
    })
    expect(result.resource.globalVariables).toEqual([
      {
        name: 'gvar',
        class: 'global',
        type: { definition: 'base-type', value: 'BOOL' },
        location: '',
        initialValue: null,
        documentation: '',
      },
    ])
  })

  it('defaults to empty tasks/instances/globalVariables when absent', () => {
    const result = parseConfigurationXml({})
    expect(result).toEqual({ resource: { tasks: [], instances: [], globalVariables: [] } })
  })
})

describe('parseConfigurationXml with the configuration that OpenPLC Editor v3 writes', () => {
  const v3Instances = {
    configurations: {
      configuration: [
        {
          '@name': 'config',
          resource: [
            {
              '@name': 'resourceA',
              task: [
                {
                  '@name': 'fast',
                  '@priority': '1',
                  '@interval': 'T#10ms',
                  pouInstance: [{ '@name': 'i0', '@typeName': 'main' }],
                },
              ],
              globalVars: [{ variable: [{ '@name': 'Level', type: { INT: '' } }] }],
            },
            {
              '@name': 'resourceB',
              task: [
                {
                  '@name': 'slow',
                  '@priority': '2',
                  '@interval': 'T#100ms',
                  pouInstance: [{ '@name': 'i1', '@typeName': 'log' }],
                },
              ],
              globalVars: [{ variable: [{ '@name': 'Level', type: { INT: '' } }] }],
            },
          ],
          globalVars: [
            { variable: [{ '@name': 'Start', type: { BOOL: '' } }] },
            {
              '@constant': 'true',
              variable: [{ '@name': 'Limit', type: { INT: '' }, initialValue: { simpleValue: { '@value': '17' } } }],
            },
          ],
        },
      ],
    },
  }

  it('takes the tasks of each resource and the globals of the configuration and of each resource', () => {
    const extras = { globalVariableLists: [], warnings: [] as string[] }
    const { resource } = parseConfigurationXml(v3Instances, extras)
    expect(resource.tasks.map((t) => t.name)).toEqual(['fast', 'slow'])
    expect(resource.instances.map((i) => `${i.task}:${i.program}`)).toEqual(['fast:main', 'slow:log'])
    expect(resource.globalVariables.map((v) => v.name)).toEqual(['Start', 'Level'])
    expect(extras.warnings).toEqual(['Global variable "Level" is declared more than once; only the first was imported'])
  })

  it('puts a constant block into a global variable list, so that its qualifier is kept', () => {
    const extras = { globalVariableLists: [] as never[], warnings: [] as string[] }
    parseConfigurationXml(v3Instances, extras)
    expect(extras.globalVariableLists).toEqual([
      {
        name: 'GVL_CONSTANT',
        qualifier: 'CONSTANT',
        variables: [expect.objectContaining({ name: 'Limit', initialValue: '17' })],
      },
    ])
  })
})
