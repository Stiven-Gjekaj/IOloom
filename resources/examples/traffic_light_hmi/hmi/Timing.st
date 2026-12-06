FUNCTION_BLOCK Timing EXTENDS HmiScreen
  VAR
    Body : HmiVerticalStack := (Gap := 16, Padding := 24);
    Title : HmiLabel := (Parent := 'Body', Text := 'Timing', Size := 24);
    GreenTime : HmiNumericInput := (Parent := 'Body', Caption := 'Green time', Unit := 's', MinValue := 2, MaxValue := 30);
    Back : HmiButton := (Parent := 'Body', Text := 'Back');
  END_VAR
  GreenTime.Value := instance0.main.green_s;
  IF Back.Clicked THEN HMI_Back(); END_IF;
END_FUNCTION_BLOCK
