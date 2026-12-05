// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Autonomy®
// Simulator HAL: the simulator has no pins and no I/O. Located variables keep the values the program and the
// debugger give them, like unlocated ones.

#include <stdint.h>

extern "C" {
#include "openplc.h"
}
#include "Arduino.h"
#include "defines.h"

uint8_t pinMask_DIN[1] = {0};
uint8_t pinMask_AIN[1] = {0};
uint8_t pinMask_DOUT[1] = {0};
uint8_t pinMask_AOUT[1] = {0};

extern "C" uint8_t set_hardware_pwm(uint8_t, float, float);

void hardwareInit() {}

uint8_t set_hardware_pwm(uint8_t, float, float)
{
    return 0;
}

void updateInputBuffers() {}

void updateOutputBuffers() {}

// ---------------------------------------------------------------------------
// IOloom: the retain store of the simulator.
//
// These STRONG symbols replace the weak defaults of openplc_retain_weak.cpp, so
// RETAIN variables are real on the simulator. The store is a block of the
// memory of the WebAssembly module. The module exports its address and size.
// A power cycle (WasmSimulatorModule) copies the block out of the old instance
// and into a new instance, before the new instance runs setup(). So the RETAIN
// values stay, and each other variable starts at its initial value, as with a
// battery that keeps the retain memory of a real board. A new build starts
// with an empty block, so it starts with no stored values.
//
// The write path is a copy in memory, so it is fast enough for each scan. The
// runtime checks the bytes (magic, layout hash, crc32) before it uses them.
// ---------------------------------------------------------------------------
#include <string.h>
#include "openplc_retain.h"

// The same cap as RETAIN_BUFFER_MAX of the runtime glue.
#define SIM_RETAIN_MAX 512
#define SIM_RETAIN_MAGIC 0x4C4F4F49UL // "IOOL"

struct SimRetainStore
{
    uint32_t magic;
    char program[OPLC_RETAIN_PROGRAM_ID_LEN];
    uint16_t len;
    uint8_t blob[SIM_RETAIN_MAX];
};

static SimRetainStore sim_retain;

// The identity of the running program, from the last read. A write stores it
// with the blob, so the stored identity always describes the stored bytes.
static char sim_retain_program[OPLC_RETAIN_PROGRAM_ID_LEN];

extern "C" openplc_retain_status_t openplc_retain_read(const char *program_md5, uint16_t md5_len,
                                                       uint8_t *out, uint16_t cap, uint16_t *out_len)
{
    if (out_len) *out_len = 0;
    if (program_md5 == NULL || md5_len < OPLC_RETAIN_PROGRAM_ID_LEN) return OPLC_RETAIN_IO_ERROR;
    memcpy(sim_retain_program, program_md5, OPLC_RETAIN_PROGRAM_ID_LEN);
    if (sim_retain.magic != SIM_RETAIN_MAGIC || sim_retain.len > SIM_RETAIN_MAX) return OPLC_RETAIN_NO_DATA;
    if (memcmp(sim_retain.program, program_md5, OPLC_RETAIN_PROGRAM_ID_LEN) != 0)
    {
        // The values are of a program that no longer runs.
        sim_retain.magic = 0;
        return OPLC_RETAIN_NO_DATA;
    }
    if (sim_retain.len > cap) return OPLC_RETAIN_TOO_LARGE;
    memcpy(out, sim_retain.blob, sim_retain.len);
    if (out_len) *out_len = sim_retain.len;
    return OPLC_RETAIN_OK;
}

extern "C" openplc_retain_status_t openplc_retain_write(const uint8_t *blob, uint16_t len)
{
    if (len > SIM_RETAIN_MAX) return OPLC_RETAIN_TOO_LARGE;
    // The magic goes last: a store that has the magic is complete.
    sim_retain.magic = 0;
    memcpy(sim_retain.program, sim_retain_program, OPLC_RETAIN_PROGRAM_ID_LEN);
    memcpy(sim_retain.blob, blob, len);
    sim_retain.len = len;
    sim_retain.magic = SIM_RETAIN_MAGIC;
    return OPLC_RETAIN_OK;
}

extern "C" openplc_retain_status_t openplc_retain_flush(void)
{
    // Each write is already in the store.
    return OPLC_RETAIN_OK;
}

// The address and the size of the store, for the power cycle of the host.
extern "C" __attribute__((export_name("sim_retain_area"))) uint32_t sim_retain_area(void)
{
    return (uint32_t)(uintptr_t)&sim_retain;
}

extern "C" __attribute__((export_name("sim_retain_area_size"))) uint32_t sim_retain_area_size(void)
{
    return (uint32_t)sizeof(sim_retain);
}
