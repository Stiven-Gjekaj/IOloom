(* Seminar 6.3 Four Switches: each of the four switches changes the lamp Q. Q is on when an odd number of switches is on. IL with XOR. *)

PROGRAM main
  VAR
    S1 : BOOL AT %IX0.0; (* Switch S1. Step 7: E 0.0. RSLogix: I:1/0 *)
    S2 : BOOL AT %IX0.1; (* Switch S2. Step 7: E 0.1. RSLogix: I:1/1 *)
    S3 : BOOL AT %IX0.2; (* Switch S3. Step 7: E 0.2. RSLogix: I:1/2 *)
    S4 : BOOL AT %IX0.3; (* Switch S4. Step 7: E 0.3. RSLogix: I:1/3 *)
    Q : BOOL AT %QX0.0; (* Lamp Q. Step 7: A 4.0. RSLogix: O:2/0 *)
  END_VAR

LD S1
XOR S2
XOR S3
XOR S4
ST Q

END_PROGRAM
