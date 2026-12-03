(* Tank Fill: Start runs the fill. The fill valve -Y1 opens below the high level switch -B2,
   and closes at it. Stop ends the fill. The drain button -S3 opens the drain valve -Y2.
   Exercise: break the wire of -B2 on the Plant page, and watch the tank overflow. *)

PROGRAM main
  VAR_EXTERNAL
    Start : BOOL;
    Stop : BOOL;
    Drain : BOOL;
    LowLevel : BOOL;
    HighLevel : BOOL;
    FillValve : BOOL;
    DrainValve : BOOL;
    Level : INT;
  END_VAR
  VAR
    Run : BOOL;
  END_VAR

Run := (Start OR Run) AND NOT Stop;
FillValve := Run AND NOT HighLevel;
DrainValve := Drain;

END_PROGRAM
