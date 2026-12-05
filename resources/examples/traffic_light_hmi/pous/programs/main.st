(* Traffic Light HMI: the traffic light with an operator screen. The screen Overview shows the lamps and starts or stops the cycle. The screen Timing sets the green time from 2 s to 30 s. *)

PROGRAM main
  VAR
    run : BOOL := TRUE;
    red AT %QX0.0 : BOOL;
    yellow AT %QX0.1 : BOOL;
    green AT %QX0.2 : BOOL;
    green_s : INT := 5;
    step : INT := 0;
    step_timer : TON;
    step_time : TIME := T#5s;
  END_VAR

(* The HMI keeps green_s between its limits. The program keeps it there too. *)
green_s := LIMIT(2, green_s, 30);

step_timer(IN := run, PT := step_time);

IF NOT run THEN
  step := 0;
ELSIF step_timer.Q THEN
  step := step + 1;
  IF step > 3 THEN
    step := 0;
  END_IF;
  step_timer(IN := FALSE);
END_IF;

CASE step OF
  0:
    red := TRUE; yellow := FALSE; green := FALSE;
    step_time := T#5s;
  1:
    red := TRUE; yellow := TRUE; green := FALSE;
    step_time := T#1s;
  2:
    red := FALSE; yellow := FALSE; green := TRUE;
    step_time := DINT_TO_TIME(INT_TO_DINT(green_s) * 1000);
  3:
    red := FALSE; yellow := TRUE; green := FALSE;
    step_time := T#2s;
END_CASE;

END_PROGRAM
