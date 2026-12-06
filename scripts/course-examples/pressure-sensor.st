(* The program of the course example Pressure Sensor, as the class writes it. *)

PROGRAM SP
  VAR
    Raw_AI0 AT %IW1 : INT;
    Pressure_barg : REAL;
  END_VAR
  (* Convert 4-20 mA to 0-16 barg *)
  Pressure_barg := (INT_TO_REAL(Raw_AI0) - 4000.0) * 16.0 / 16000.0;
  IF Pressure_barg < 0.0 THEN
    Pressure_barg := 0.0;
  ELSIF Pressure_barg > 16.0 THEN
    Pressure_barg := 16.0;
  END_IF;
END_PROGRAM
