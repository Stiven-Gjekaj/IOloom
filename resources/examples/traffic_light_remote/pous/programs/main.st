(* Traffic Light Remote I/O: the traffic light, with its I/O on the coils of a remote Modbus TCP device, for example the Schneider M251 of the class. The simulator reads coil 0 into Run and writes Red, Yellow and Green to coils 8, 9 and 10. While Run is FALSE, the light stays red. Set the IP address of the device in the remote device M251. *)

PROGRAM main
  VAR_EXTERNAL
    Run : BOOL;
    Red : BOOL;
    Yellow : BOOL;
    Green : BOOL;
  END_VAR
  VAR
    step : INT := 0;
    step_timer : TON;
    step_time : TIME := T#5s;
  END_VAR

step_timer(IN := Run, PT := step_time);

IF step_timer.Q THEN
  step := step + 1;
  IF step > 3 THEN
    step := 0;
  END_IF;
  step_timer(IN := FALSE);
END_IF;

IF NOT Run THEN
  step := 0;
END_IF;

CASE step OF
  0:
    Red := TRUE; Yellow := FALSE; Green := FALSE;
    step_time := T#5s;
  1:
    Red := TRUE; Yellow := TRUE; Green := FALSE;
    step_time := T#1s;
  2:
    Red := FALSE; Yellow := FALSE; Green := TRUE;
    step_time := T#5s;
  3:
    Red := FALSE; Yellow := TRUE; Green := FALSE;
    step_time := T#2s;
END_CASE;

END_PROGRAM
