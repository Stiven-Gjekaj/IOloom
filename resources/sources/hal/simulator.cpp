// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Autonomy®
// Simulator HAL — derived from the former Mega/Due HAL.
//
// Identical I/O wiring (digital + analog mappings against PINMASK_*)
// so the simulator's view of pin layout matches what the editor's
// Mega/Due board uses.  The PWM Controller code path is dropped:
// it pulls in AVR_PWM.h / SAMDUE_PWM.h, which arduino-cli on the
// compiler-service backend doesn't have installed (the editor
// installs those as user-level Arduino libraries; the centralised
// compiler-service ships only the arduino:avr core).  The simulator
// has no real PWM hardware anyway — the C-based PWM block isn't
// exercisable inside avr8js — so `set_hardware_pwm` becomes a no-op
// stub.  If we ever virtualise PWM, this is the file to revisit.

#include <stdlib.h>
extern "C" {
#include "openplc.h"
}
#include "Arduino.h"
#include "defines.h"

//Create the I/O pin masks
uint8_t pinMask_DIN[] = {PINMASK_DIN};
uint8_t pinMask_AIN[] = {PINMASK_AIN};
uint8_t pinMask_DOUT[] = {PINMASK_DOUT};
uint8_t pinMask_AOUT[] = {PINMASK_AOUT};

extern "C" uint8_t set_hardware_pwm(uint8_t, float, float); //this call is required for the C-based PWM block on the Editor

void hardwareInit()
{
    for (int i = 0; i < NUM_DISCRETE_INPUT; i++)
    {
		uint8_t pin = pinMask_DIN[i];
        pinMode(pin, INPUT);
    }

    for (int i = 0; i < NUM_ANALOG_INPUT; i++)
    {
		uint8_t pin = pinMask_AIN[i];
        pinMode(pin, INPUT);
    }

    for (int i = 0; i < NUM_DISCRETE_OUTPUT; i++)
    {
		uint8_t pin = pinMask_DOUT[i];
        pinMode(pin, OUTPUT);
    }

    for (int i = 0; i < NUM_ANALOG_OUTPUT; i++)
    {
		uint8_t pin = pinMask_AOUT[i];
        pinMode(pin, OUTPUT);
    }
}

// No real PWM hardware to drive inside the avr8js simulator — return
// 0 so any project using the C-based PWM block fails the soft check
// (matching the "channel unsupported" semantics) instead of crashing
// the link with an unresolved symbol.
uint8_t set_hardware_pwm(uint8_t /*ch*/, float /*freq*/, float /*duty*/)
{
    return 0;
}

void updateInputBuffers()
{
    for (int i = 0; i < NUM_DISCRETE_INPUT; i++)
    {
		uint8_t pin = pinMask_DIN[i];
        if (bool_input[i/8][i%8] != NULL)
            *bool_input[i/8][i%8] = digitalRead(pin);
    }

    for (int i = 0; i < NUM_ANALOG_INPUT; i++)
    {
		uint8_t pin = pinMask_AIN[i];
        if (int_input[i] != NULL)
            *int_input[i] = (analogRead(pin) * 64);
    }
}

void updateOutputBuffers()
{
    for (int i = 0; i < NUM_DISCRETE_OUTPUT; i++)
    {
		uint8_t pin = pinMask_DOUT[i];
        if (bool_output[i/8][i%8] != NULL)
            digitalWrite(pin, *bool_output[i/8][i%8]);
    }
    for (int i = 0; i < NUM_ANALOG_OUTPUT; i++)
    {
		uint8_t pin = pinMask_AOUT[i];
        if (int_output[i] != NULL)
            analogWrite(pin, (*int_output[i] / 256));
    }
}

// ---------------------------------------------------------------------------
// IOloom: the retain store of the simulator.
//
// These STRONG symbols replace the weak defaults of openplc_retain_weak.cpp, so
// RETAIN variables are real on the simulator. The store is in the `.noinit`
// section: the start code of avr-libc clears `.bss` and copies `.data`, but it
// does not touch `.noinit`. A power cycle of the simulator (SimulatorModule.
// powerCycle) starts the CPU again from reset and keeps the bytes of the SRAM,
// as a battery keeps the SRAM of a real board. So the RETAIN values stay, and
// each other variable goes back to its initial value. A new firmware starts
// with a clear SRAM, so it starts with no stored values.
//
// The write path is a copy into SRAM, so it is fast enough for each scan, and
// the store is always durable for a power cycle. The runtime checks the bytes
// (magic, layout hash, crc32) before it uses them.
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

static SimRetainStore sim_retain __attribute__((section(".noinit")));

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
