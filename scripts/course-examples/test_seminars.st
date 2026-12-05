TEST 'Seminar 1: BCD display of 80, and -7 as a byte'
  VAR u : S1_Numbers; END_VAR
  u(N := 80, S := -7);
  ASSERT_EQ(u.Bcd, 128);
  ASSERT_EQ(u.Bits, 249);
END_TEST

TEST 'Seminar 5, exercise 4 in IL'
  VAR u : S5_WritingLight; END_VAR
  u(S1 := FALSE, S2 := TRUE, S3 := TRUE); ASSERT_TRUE(u.P);
  u(S1 := TRUE, S2 := TRUE, S3 := TRUE); ASSERT_FALSE(u.P);
  u(S1 := FALSE, S2 := FALSE, S3 := TRUE); ASSERT_FALSE(u.P);
END_TEST

TEST 'Seminar 5, exercise 5 in IL: only all three OK keeps the lamp off'
  VAR u : S5_TurbineAlarm; END_VAR
  u(S1 := TRUE, S2 := TRUE, S3 := TRUE); ASSERT_FALSE(u.P);
  u(S1 := TRUE, S2 := FALSE, S3 := TRUE); ASSERT_TRUE(u.P);
  u(S1 := FALSE, S2 := FALSE, S3 := FALSE); ASSERT_TRUE(u.P);
END_TEST

TEST 'Seminar 6, exercise 3 in IL: odd count of switches'
  VAR u : S6_FourSwitches; END_VAR
  u(S1 := FALSE, S2 := FALSE, S3 := FALSE, S4 := FALSE); ASSERT_FALSE(u.Q);
  u(S1 := FALSE, S2 := FALSE, S3 := FALSE, S4 := TRUE); ASSERT_TRUE(u.Q);
  u(S1 := FALSE, S2 := TRUE, S3 := TRUE, S4 := TRUE); ASSERT_TRUE(u.Q);
  u(S1 := TRUE, S2 := TRUE, S3 := TRUE, S4 := TRUE); ASSERT_FALSE(u.Q);
END_TEST

TEST 'Seminar 6, exercise 4 in IL with a relay'
  VAR u : S6_Reactor; END_VAR
  u(S1 := TRUE, S2 := TRUE, S3 := TRUE, S4 := FALSE); ASSERT_TRUE(u.V); ASSERT_FALSE(u.P);
  u(S1 := FALSE, S2 := TRUE, S3 := TRUE, S4 := FALSE); ASSERT_FALSE(u.V); ASSERT_TRUE(u.P);
  u(S1 := TRUE, S2 := TRUE, S3 := TRUE, S4 := TRUE); ASSERT_FALSE(u.V); ASSERT_TRUE(u.P);
END_TEST

TEST 'Seminar 6, exercise 1'
  VAR u : S6_Light; END_VAR
  u(Grace := TRUE, Sam := TRUE, Sue := FALSE, George := FALSE); ASSERT_TRUE(u.Light);
  u(Grace := TRUE, Sam := TRUE, Sue := TRUE, George := FALSE); ASSERT_FALSE(u.Light);
  u(Grace := FALSE, Sam := FALSE, Sue := TRUE, George := TRUE); ASSERT_TRUE(u.Light);
END_TEST

TEST 'Seminar 7, exercise 1: the table of the two fans'
  VAR u : S7_Tunnel; END_VAR
  u(S1 := FALSE, S2 := FALSE, S3 := FALSE); ASSERT_TRUE(u.M1); ASSERT_TRUE(u.M2);
  u(S1 := TRUE, S2 := FALSE, S3 := FALSE); ASSERT_FALSE(u.M1); ASSERT_TRUE(u.M2);
  u(S1 := TRUE, S2 := TRUE, S3 := FALSE); ASSERT_TRUE(u.M1); ASSERT_FALSE(u.M2);
  u(S1 := TRUE, S2 := TRUE, S3 := TRUE); ASSERT_FALSE(u.M1); ASSERT_FALSE(u.M2);
END_TEST

TEST 'Seminar 7, exercise 2: the doors'
  VAR u : S7_Doors; END_VAR
  u(S1 := TRUE, S2 := FALSE, S3 := TRUE, S4 := FALSE); ASSERT_FALSE(u.P);
  u(S1 := TRUE, S2 := TRUE, S3 := TRUE, S4 := FALSE); ASSERT_TRUE(u.P);
  u(S1 := FALSE, S2 := FALSE, S3 := FALSE, S4 := TRUE); ASSERT_TRUE(u.P);
END_TEST

TEST 'Seminar 8, exercise 1: oil 90 s after the compressor, or at once when hot'
  VAR u : S8_OilPipe; END_VAR
  u(AUX5 := TRUE, TS1 := FALSE); ASSERT_TRUE(u.MS3); ASSERT_FALSE(u.MS4);
  ADVANCE_TIME(T#89s); u(AUX5 := TRUE, TS1 := FALSE); ASSERT_FALSE(u.MS4);
  ADVANCE_TIME(T#1s); u(AUX5 := TRUE, TS1 := FALSE); ASSERT_TRUE(u.MS4);
  u(AUX5 := FALSE, TS1 := TRUE); ASSERT_TRUE(u.MS4);
END_TEST

TEST 'Seminar 8, exercise 2: three presses, 10 s steps, three presses off'
  VAR u : S8_Leds; i : INT; END_VAR
  FOR i := 1 TO 3 DO u(S := TRUE); u(S := FALSE); END_FOR;
  ASSERT_TRUE(u.L1); ASSERT_FALSE(u.L2);
  ADVANCE_TIME(T#10s); u(S := FALSE); ASSERT_TRUE(u.L2); ASSERT_FALSE(u.L3);
  ADVANCE_TIME(T#10s); u(S := FALSE); ASSERT_TRUE(u.L3);
  FOR i := 1 TO 2 DO u(S := TRUE); u(S := FALSE); END_FOR;
  ASSERT_TRUE(u.L1);
  u(S := TRUE); u(S := FALSE);
  ASSERT_FALSE(u.L1); ASSERT_FALSE(u.L2); ASSERT_FALSE(u.L3);
  FOR i := 1 TO 3 DO u(S := TRUE); u(S := FALSE); END_FOR;
  ASSERT_TRUE(u.L1);
END_TEST

TEST 'Seminar 3: 1 Hz sampled at 2 Hz loses all, at 4 Hz it does not; the hold keeps the sample'
  VAR a, b : S3_Sampler; i : INT; END_VAR
  a(F := 1.0, TS := T#500ms); ASSERT_NEAR(a.Y, 0.0, 0.001);
  ADVANCE_TIME(T#500ms); a(F := 1.0, TS := T#500ms); ASSERT_NEAR(a.Y, 0.0, 0.001);
  ADVANCE_TIME(T#500ms); a(F := 1.0, TS := T#500ms); ASSERT_NEAR(a.Y, 0.0, 0.001);
  ADVANCE_TIME(T#500ms); a(F := 1.0, TS := T#500ms); ASSERT_NEAR(a.Y, 0.0, 0.001);
  ASSERT_EQ(a.K, 4);
  b(F := 1.0, TS := T#250ms); ASSERT_NEAR(b.Y, 0.0, 0.001);
  ADVANCE_TIME(T#250ms); b(F := 1.0, TS := T#250ms); ASSERT_NEAR(b.Y, 5.0, 0.001);
  ADVANCE_TIME(T#100ms); b(F := 1.0, TS := T#250ms); ASSERT_NEAR(b.Y, 5.0, 0.001);
  ADVANCE_TIME(T#150ms); b(F := 1.0, TS := T#250ms); ASSERT_NEAR(b.Y, 0.0, 0.001);
  ADVANCE_TIME(T#250ms); b(F := 1.0, TS := T#250ms); ASSERT_NEAR(b.Y, -5.0, 0.001);
END_TEST
