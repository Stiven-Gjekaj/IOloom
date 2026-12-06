(* Pressure Sensor: the transmitter gives 4-20 mA on %IW1, read as 4000 to 20000. The program scales it to 0-16 barg. In a debug session, set the raw value with the slider of the analog inputs, and type the range 4000 to 20000 = 0 to 16 barg. *)

PROGRAM main
  VAR
    Raw_AI0 : INT AT %IW1; (* Pressure transmitter, 4-20 mA read as 4000 to 20000. Step 7: EW 1. RSLogix: I:3.0 *)
    Pressure_barg : REAL; (* Pressure, 0 to 16 barg *)
  END_VAR

(* Convert 4-20 mA to 0-16 barg *)
Pressure_barg := (INT_TO_REAL(Raw_AI0) - 4000.0) * 16.0 / 16000.0;
IF Pressure_barg < 0.0 THEN
  Pressure_barg := 0.0;
ELSIF Pressure_barg > 16.0 THEN
  Pressure_barg := 16.0;
END_IF;

END_PROGRAM
