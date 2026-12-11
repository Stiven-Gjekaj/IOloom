# Vendor format samples

These files are samples of Rockwell L5X and Siemens SimaticML. The tests of
the engineering exchange (roadmap P16) read them. IOloom does not change
them. Each file comes from a public repository at the commit given below.

Rockwell, Studio 5000 and Logix are trademarks of Rockwell Automation.
Siemens, TIA Portal, SIMATIC and STEP 7 are trademarks of Siemens AG. IOloom
is not affiliated with them.

## L5X

| File | Source | Commit |
|---|---|---|
| `l5x/LmExpX_AOI.L5X` | https://github.com/JeremyMedders/LogixLibraries, `src/Math/LmExpX_AOI.L5X` | `b27a0e7fdf99f644d3d32fb84d45810db469a8f7` |
| `l5x/Dev_Stacklight_Program.L5X` | https://github.com/JeremyMedders/LogixLibraries, `src/Device/Generic/Dev_Stacklight_Program.L5X` | `b27a0e7fdf99f644d3d32fb84d45810db469a8f7` |
| `l5x/udtBit.L5X` | https://github.com/NothinRandom/CoDeSys_EIP, `Examples/Rockwell/Struct/udtBit.L5X` | `993c68dd2f9d88d076ae98eb2a074e2c4b349efa` |

## SimaticML

| File | Source | Commit |
|---|---|---|
| `simaticml/MCPVerify_FC_LAD_v3.xml` | https://github.com/bulaofen0036-coder/TIA_Portal_Openness_MCP, `tools/tiaportal-mcp/skill/lad-cookbook/MCPVerify_FC_LAD_v3.xml` | `fa84a6dda913850d66c854c155652b8a4f1b190e` |
| `simaticml/TgpUnit_TemplateFC_FBD.xml` | https://github.com/Sparkz400/TIA_MCP, `fixtures/typed-graphical/native/TgpUnit_TemplateFC_FBD.xml` | `f7bf18284dcf7510370ebbe7a238e8a7f644f321` |

## Licences

The first four files are under the MIT License, with these notices:

- Copyright (c) 2023 Jeremy Medders (LogixLibraries)
- Copyright (c) 2021 NothinRandom (CoDeSys_EIP)
- Copyright (c) 2026 bulaofen0036-coder (TIA_Portal_Openness_MCP)

    Permission is hereby granted, free of charge, to any person obtaining a copy
    of this software and associated documentation files (the "Software"), to deal
    in the Software without restriction, including without limitation the rights
    to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
    copies of the Software, and to permit persons to whom the Software is
    furnished to do so, subject to the following conditions:

    The above copyright notice and this permission notice shall be included in all
    copies or substantial portions of the Software.

    THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
    IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
    FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
    AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
    LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
    OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
    SOFTWARE.

`simaticml/TgpUnit_TemplateFC_FBD.xml` is under the Apache License 2.0.
[LICENSE-Apache-2.0.txt](LICENSE-Apache-2.0.txt) holds the licence. The
NOTICE file of its source says:

    TIA MCP
    Copyright 2026 Nico Schürmann

    This product includes software developed by Nico Schürmann
    (https://github.com/Sparkz400/TIA_MCP).
