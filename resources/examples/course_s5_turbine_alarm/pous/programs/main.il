(* Seminar 5.5 Turbine Alarm: the alarm P is on when one of the sensors S1, S2, S3 is off. P = NOT S1 OR NOT S2 OR NOT S3. IL. *)

PROGRAM main
  VAR
    S1 : BOOL AT %IX0.0; (* Sensor S1, 1 = OK. Step 7: E 0.0. RSLogix: I:1/0 *)
    S2 : BOOL AT %IX0.1; (* Sensor S2, 1 = OK. Step 7: E 0.1. RSLogix: I:1/1 *)
    S3 : BOOL AT %IX0.2; (* Sensor S3, 1 = OK. Step 7: E 0.2. RSLogix: I:1/2 *)
    P : BOOL AT %QX0.0; (* Alarm lamp P. Step 7: A 4.0. RSLogix: O:2/0 *)
  END_VAR

LDN S1
ORN S2
ORN S3
ST P

END_PROGRAM
