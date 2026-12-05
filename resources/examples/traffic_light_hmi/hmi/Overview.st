FUNCTION_BLOCK Overview EXTENDS HmiScreen
  VAR
    Body : HmiVerticalStack := (Gap := 16, Padding := 24);
    Title : HmiLabel := (Parent := 'Body', Text := 'Traffic light', Size := 24);
    Red : HmiLamp := (Parent := 'Body', Caption := 'Red', OnColor := COLOR.Red);
    Yellow : HmiLamp := (Parent := 'Body', Caption := 'Yellow', OnColor := COLOR.Yellow);
    Green : HmiLamp := (Parent := 'Body', Caption := 'Green', OnColor := COLOR.Green);
    Run : HmiToggleButton := (Parent := 'Body', OnText := 'Stop', OffText := 'Start');
    Timing : HmiButton := (Parent := 'Body', Text := 'Timing');
  END_VAR
  Red.Value := instance0.main.red;
  Yellow.Value := instance0.main.yellow;
  Green.Value := instance0.main.green;
  Run.Value := instance0.main.run;
  IF Timing.Clicked THEN HMI_Show(HMI_SCREEN#Timing); END_IF;
END_FUNCTION_BLOCK
