(* The logic of the course seminars, as function blocks, so that the STruC++ test runner can
   test it. The course examples in resources/examples hold the same logic as programs.
   Check it with:
     npx strucpp seminars.st --test test_seminars.st --cxx-flags "-std=c++17 -w"
   docs/course-examples.md tells how to check the examples themselves. *)

(* Seminar 5, exercise 4: writing light. Only IL, as the seminar writes it for CoDeSys. *)
FUNCTION_BLOCK S5_WritingLight
  VAR_INPUT S1, S2, S3 : BOOL; END_VAR
  VAR_OUTPUT P : BOOL; END_VAR
  LDN S1
  AND S2
  AND S3
  ST P
END_FUNCTION_BLOCK

(* Seminar 5, exercise 5: turbine alarm, P = NOT S1 OR NOT S2 OR NOT S3. *)
FUNCTION_BLOCK S5_TurbineAlarm
  VAR_INPUT S1, S2, S3 : BOOL; END_VAR
  VAR_OUTPUT P : BOOL; END_VAR
  LDN S1
  ORN S2
  ORN S3
  ST P
END_FUNCTION_BLOCK

(* Seminar 6, exercise 3: four switches, IL with XOR. *)
FUNCTION_BLOCK S6_FourSwitches
  VAR_INPUT S1, S2, S3, S4 : BOOL; END_VAR
  VAR_OUTPUT Q : BOOL; END_VAR
  LD S1
  XOR S2
  XOR S3
  XOR S4
  ST Q
END_FUNCTION_BLOCK

(* Seminar 6, exercise 4: reactor, with an internal relay. *)
FUNCTION_BLOCK S6_Reactor
  VAR_INPUT S1, S2, S3, S4 : BOOL; END_VAR
  VAR_OUTPUT V, P : BOOL; END_VAR
  VAR Relay : BOOL; END_VAR
  LDN S1
  ORN S2
  ORN S3
  OR S4
  ST Relay
  LDN Relay
  ST V
  LD Relay
  ST P
END_FUNCTION_BLOCK

(* Seminar 6, exercise 1 and seminar 7, in ST. *)
FUNCTION_BLOCK S6_Light
  VAR_INPUT Grace, Sam, Sue, George : BOOL; END_VAR
  VAR_OUTPUT Light : BOOL; END_VAR
  Light := (Grace AND Sam AND NOT Sue) OR George;
END_FUNCTION_BLOCK

FUNCTION_BLOCK S7_Tunnel
  VAR_INPUT S1, S2, S3 : BOOL; END_VAR
  VAR_OUTPUT M1, M2 : BOOL; END_VAR
  VAR n : INT; END_VAR
  n := BOOL_TO_INT(NOT S1) + BOOL_TO_INT(NOT S2) + BOOL_TO_INT(NOT S3);
  M1 := (n = 1) OR (n = 3);
  M2 := n >= 2;
END_FUNCTION_BLOCK

FUNCTION_BLOCK S7_Doors
  VAR_INPUT S1, S2, S3, S4 : BOOL; END_VAR
  VAR_OUTPUT P : BOOL; END_VAR
  P := NOT (S1 XOR S2) OR NOT (S3 XOR S4);
END_FUNCTION_BLOCK

(* Seminar 8, exercise 1: compressor and oil pipe. *)
FUNCTION_BLOCK S8_OilPipe
  VAR_INPUT AUX5, TS1 : BOOL; END_VAR
  VAR_OUTPUT MS3, MS4 : BOOL; END_VAR
  VAR T1 : TON; END_VAR
  MS3 := AUX5;
  T1(IN := MS3, PT := T#90s);
  MS4 := T1.Q OR TS1;
END_FUNCTION_BLOCK

(* Seminar 8, exercise 2: three LEDs, three presses on, three more presses off.
   Two counters, as in the seminar: N1 (PV 3) and N2 (PV 6). *)
FUNCTION_BLOCK S8_Leds
  VAR_INPUT S : BOOL; END_VAR
  VAR_OUTPUT L1, L2, L3 : BOOL; END_VAR
  VAR N1, N2 : CTU; T1, T2 : TON; Done : BOOL; END_VAR
  N1(CU := S, R := Done, PV := 3);
  N2(CU := S, R := Done, PV := 6);
  Done := N2.Q;
  L1 := N1.Q AND NOT N2.Q;
  T1(IN := L1, PT := T#10s);
  L2 := T1.Q;
  T2(IN := L2, PT := T#10s);
  L3 := T2.Q;
END_FUNCTION_BLOCK

(* Seminar 3 and 4: sample 5*sin(2*pi*f*t) every Ts, and hold the sample (zero-order hold). *)
FUNCTION_BLOCK S3_Sampler
  VAR_INPUT F : REAL; TS : TIME; END_VAR
  VAR_OUTPUT Y : REAL; K : INT; END_VAR
  VAR Clock : TON; NextT : TIME; END_VAR
  Clock(IN := TRUE, PT := T#24h);
  IF Clock.ET >= NextT THEN
    Y := 5.0 * SIN(2.0 * 3.14159265 * F * TIME_TO_REAL(NextT) / 1000.0);
    K := K + 1;
    NextT := NextT + TS;
  END_IF;
END_FUNCTION_BLOCK

(* Seminar 1: a number display with BCD, and a negative number in two's complement. *)
FUNCTION_BLOCK S1_Numbers
  VAR_INPUT N : INT; S : SINT; END_VAR
  VAR_OUTPUT Bcd : WORD; Bits : BYTE; END_VAR
  Bcd := INT_TO_BCDC(N);
  Bits := SINT_TO_BYTE(S);
END_FUNCTION_BLOCK
