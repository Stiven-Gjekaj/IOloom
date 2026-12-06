(* Seminar 5.4 Writing Light: the light P is on when S1 is off, and S2 and S3 are on. IL, as the seminar writes it. *)

PROGRAM main
  VAR
    S1 : BOOL AT %IX0.0; (* Switch S1. Step 7: E 0.0. RSLogix: I:1/0 *)
    S2 : BOOL AT %IX0.1; (* Switch S2. Step 7: E 0.1. RSLogix: I:1/1 *)
    S3 : BOOL AT %IX0.2; (* Switch S3. Step 7: E 0.2. RSLogix: I:1/2 *)
    P : BOOL AT %QX0.0; (* Writing light P. Step 7: A 4.0. RSLogix: O:2/0 *)
  END_VAR

LDN S1
AND S2
AND S3
ST P

END_PROGRAM
