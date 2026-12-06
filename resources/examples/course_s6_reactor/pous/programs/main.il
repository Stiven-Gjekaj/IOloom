(* Seminar 6.4 Reactor: the internal relay is on when a sensor S1, S2, S3 is off or S4 is on. The relay closes the valve V and lights the alarm P. IL. *)

PROGRAM main
  VAR
    S1 : BOOL AT %IX0.0; (* Sensor S1, 1 = OK. Step 7: E 0.0. RSLogix: I:1/0 *)
    S2 : BOOL AT %IX0.1; (* Sensor S2, 1 = OK. Step 7: E 0.1. RSLogix: I:1/1 *)
    S3 : BOOL AT %IX0.2; (* Sensor S3, 1 = OK. Step 7: E 0.2. RSLogix: I:1/2 *)
    S4 : BOOL AT %IX0.3; (* Sensor S4, 1 = fault. Step 7: E 0.3. RSLogix: I:1/3 *)
    V : BOOL AT %QX0.0; (* Valve V, open while all is OK. Step 7: A 4.0. RSLogix: O:2/0 *)
    P : BOOL AT %QX0.1; (* Alarm lamp P. Step 7: A 4.1. RSLogix: O:2/1 *)
    Relay : BOOL AT %MX0.0; (* Internal relay. Step 7: M 0.0. RSLogix: B3:0/0 *)
  END_VAR

LDN S1
ORN S2
ORN S3
OR S4
ST Relay
LDN Relay
ST V
LD Relay
ST P

END_PROGRAM
