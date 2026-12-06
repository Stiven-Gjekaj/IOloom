// A PLCopen XML export in the form that EcoStruxure Machine Expert writes (roadmap P14). Machine
// Expert is built on CODESYS V3.5. No real export of the class was available, so this file
// follows the CODESYS form: TC6 2.00, the text in <xhtml>, the 3S addData entries, the MAST task
// with an XML duration, and a program instance with an empty typeName.
import { iecTimeFromXmlDuration } from '../codesys-extras'
import { parsePlcopenXml } from '../index'

const xhtml = (text: string) => `<xhtml xmlns="http://www.w3.org/1999/xhtml">${text}</xhtml>`
const objectId = (id: string) =>
  `<data name="http://www.3s-software.com/plcopenxml/objectid" handleUnknown="discard"><ObjectId>${id}</ObjectId></data>`

const machineExpertXml = `<?xml version="1.0" encoding="utf-8"?>
<project xmlns="http://www.plcopen.org/xml/tc6_0200">
  <fileHeader companyName="Schneider Electric" productName="EcoStruxure Machine Expert" productVersion="V2.2" creationDateTime="2026-12-05T10:00:00.0000000"/>
  <contentHeader name="Seminar7" modificationDateTime="2026-12-05T10:00:00">
    <coordinateInfo><fbd><scaling x="1" y="1"/></fbd><ld><scaling x="1" y="1"/></ld><sfc><scaling x="1" y="1"/></sfc></coordinateInfo>
    <addData><data name="http://www.3s-software.com/plcopenxml/projectinformation" handleUnknown="implementation"><ProjectInformation/></data></addData>
  </contentHeader>
  <types>
    <dataTypes>
      <dataType name="E_Mode">
        <baseType><enum><values><value name="Off" value="0"/><value name="Auto" value="1"/></values></enum></baseType>
        <addData>
          <data name="http://www.3s-software.com/plcopenxml/attributes" handleUnknown="implementation"><Attributes><Attribute Name="qualified_only" Value=""/></Attributes></data>
          ${objectId('11111111-1111-1111-1111-111111111111')}
        </addData>
      </dataType>
    </dataTypes>
    <pous>
      <pou name="FB_Fan" pouType="functionBlock">
        <interface>
          <inputVars><variable name="Run"><type><BOOL/></type></variable></inputVars>
          <outputVars><variable name="Q"><type><BOOL/></type></variable></outputVars>
          <addData><data name="http://www.3s-software.com/plcopenxml/interfaceasplaintext" handleUnknown="implementation"><InterfaceAsPlainText>${xhtml('FUNCTION_BLOCK FB_Fan EXTENDS FB_Base IMPLEMENTS I_Fan')}</InterfaceAsPlainText></data></addData>
        </interface>
        <body><ST>${xhtml('Q := Run;')}</ST></body>
        <addData>
          <data name="http://www.3s-software.com/plcopenxml/pouinheritance" handleUnknown="implementation"><Inheritance><Extends>FB_Base</Extends><Implements>I_Fan</Implements></Inheritance></data>
          <data name="http://www.3s-software.com/plcopenxml/method" handleUnknown="implementation"><Method name="Reset" ObjectId="22222222-2222-2222-2222-222222222222"><interface><returnType><BOOL/></returnType></interface><body><ST>${xhtml('Reset := TRUE;')}</ST></body></Method></data>
          ${objectId('33333333-3333-3333-3333-333333333333')}
        </addData>
      </pou>
      <pou name="POU" pouType="program">
        <interface>
          <localVars>
            <variable name="S1" address="%IX0.0"><type><BOOL/></type><documentation>${xhtml('Smoke sensor')}</documentation>
              <addData><data name="http://www.3s-software.com/plcopenxml/attributes" handleUnknown="implementation"><Attributes><Attribute Name="symbol" Value="readwrite"/></Attributes></data></addData>
            </variable>
            <variable name="M1" address="%QX0.0"><type><BOOL/></type></variable>
            <variable name="Fan"><type><derived name="FB_Fan"/></type></variable>
          </localVars>
        </interface>
        <actions>
          <action name="A_Init"><body><ST>${xhtml('M1 := FALSE;')}</ST></body></action>
        </actions>
        <body><ST>${xhtml('M1 := NOT S1;')}</ST></body>
        <addData>${objectId('44444444-4444-4444-4444-444444444444')}</addData>
      </pou>
    </pous>
  </types>
  <instances>
    <configurations>
      <configuration name="MyController">
        <resource name="Application">
          <task name="MAST" interval="PT0.02S" priority="1">
            <pouInstance name="POU" typeName=""><documentation>${xhtml('')}</documentation></pouInstance>
            <addData><data name="http://www.3s-software.com/plcopenxml/tasksettings" handleUnknown="implementation"><TaskSettings KindOfTask="Cyclic" Interval="20" IntervalUnit="ms" WithinSPSTimeSlicing="true"><Watchdog Enabled="false" TimeUnit="ms" Sensitivity="1"/></TaskSettings></data></addData>
          </task>
          <task name="FAST" priority="0">
            <addData><data name="http://www.3s-software.com/plcopenxml/tasksettings" handleUnknown="implementation"><TaskSettings KindOfTask="Cyclic" Interval="5" IntervalUnit="ms"/></data></addData>
          </task>
          <addData>
            <data name="http://www.3s-software.com/plcopenxml/globalvars" handleUnknown="implementation">
              <globalVars name="GVL"><variable name="Alarm" address="%MX0.0"><type><BOOL/></type></variable></globalVars>
            </data>
          </addData>
        </resource>
      </configuration>
    </configurations>
  </instances>
  <addData>
    <data name="http://www.3s-software.com/plcopenxml/projectstructure" handleUnknown="discard"><ProjectStructure><Object Name="POU" ObjectId="44444444-4444-4444-4444-444444444444"/></ProjectStructure></data>
  </addData>
</project>`

describe('a PLCopen export of Machine Expert', () => {
  const result = parsePlcopenXml(machineExpertXml)

  it('reads the project name, the POUs, the variables with their addresses, and the enum', () => {
    expect(result.projectName).toBe('Seminar7')
    expect(result.projectData.pous.map((pou) => [pou.name, pou.pouType, pou.body])).toEqual([
      ['FB_Fan', 'function-block', { language: 'st', value: 'Q := Run;' }],
      ['POU', 'program', { language: 'st', value: 'M1 := NOT S1;' }],
    ])
    const variables = result.projectData.pous[1].interface?.variables ?? []
    expect(variables.map((v) => [v.name, v.location, v.documentation])).toEqual([
      ['S1', '%IX0.0', 'Smoke sensor'],
      ['M1', '%QX0.0', ''],
      ['Fan', '', ''],
    ])
    expect(result.projectData.dataTypes).toEqual([
      { name: 'E_Mode', derivation: 'enumerated', values: [{ description: 'Off' }, { description: 'Auto' }] },
    ])
  })

  it('turns the XML duration of the MAST task into IEC TIME, and reads a task with its settings only', () => {
    expect(result.projectData.configurations.resource.tasks).toEqual([
      { name: 'MAST', triggering: 'Cyclic', interval: 'T#20ms', priority: 1 },
      { name: 'FAST', triggering: 'Cyclic', interval: 'T#5ms', priority: 0 },
    ])
  })

  it('calls the POU of the same name when the instance has an empty typeName', () => {
    expect(result.projectData.configurations.resource.instances).toEqual([
      { name: 'POU', task: 'MAST', program: 'POU' },
    ])
  })

  it('keeps the EXTENDS and IMPLEMENTS clauses of a function block', () => {
    expect(result.projectData.pous[0].declarationClauses).toBe('EXTENDS FB_Base IMPLEMENTS I_Fan')
  })

  it('reads the global variable list from the addData of the resource', () => {
    expect(result.projectData.globalVariableLists).toMatchObject([
      { name: 'GVL', variables: [{ name: 'Alarm', location: '%MX0.0' }] },
    ])
  })

  it('tells the user about each method and action that it cannot import', () => {
    expect(result.warnings).toEqual([
      'POU "FB_Fan": the method "Reset" was not imported, because IOloom has no methods',
      'POU "POU": the action "A_Init" was not imported, because IOloom has no actions',
    ])
  })
})

describe('iecTimeFromXmlDuration', () => {
  it('turns an XML duration into IEC TIME', () => {
    expect(iecTimeFromXmlDuration('PT0.02S')).toBe('T#20ms')
    expect(iecTimeFromXmlDuration('PT1S')).toBe('T#1s')
    expect(iecTimeFromXmlDuration('PT1M30S')).toBe('T#90s')
    expect(iecTimeFromXmlDuration('pt0.1s')).toBe('T#100ms')
  })

  it('gives null for text that is not an XML duration', () => {
    expect(iecTimeFromXmlDuration('T#20ms')).toBeNull()
    expect(iecTimeFromXmlDuration('PT')).toBeNull()
    expect(iecTimeFromXmlDuration('')).toBeNull()
  })
})
