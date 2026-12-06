(* IEC 61131-3 BCD conversion functions.
   A BCD value holds one decimal digit in each group of 4 bits: 80 is 16#80.
   A value out of range gives all bits 1 in the BCD result.
   A BCD value with a digit larger than 9 gives -1. *)

FUNCTION DINT_TO_BCD_DWORD : DWORD
  VAR_INPUT
    IN : DINT;
  END_VAR
  VAR
    rest : DINT;
    shift : INT;
    result : DWORD;
  END_VAR
  IF IN < 0 OR IN > 99999999 THEN
    DINT_TO_BCD_DWORD := 16#FFFFFFFF;
    RETURN;
  END_IF;
  rest := IN;
  result := 0;
  shift := 0;
  WHILE rest > 0 DO
    result := result OR SHL(DINT_TO_DWORD(rest MOD 10), shift);
    rest := rest / 10;
    shift := shift + 4;
  END_WHILE;
  DINT_TO_BCD_DWORD := result;
END_FUNCTION

FUNCTION DWORD_BCD_TO_DINT : DINT
  VAR_INPUT
    IN : DWORD;
  END_VAR
  VAR
    rest : DWORD;
    digit : DINT;
    factor : DINT;
    result : DINT;
    i : INT;
  END_VAR
  rest := IN;
  result := 0;
  factor := 1;
  FOR i := 1 TO 8 DO
    digit := DWORD_TO_DINT(rest AND 16#F);
    IF digit > 9 THEN
      DWORD_BCD_TO_DINT := -1;
      RETURN;
    END_IF;
    result := result + digit * factor;
    factor := factor * 10;
    rest := SHR(rest, 4);
  END_FOR;
  DWORD_BCD_TO_DINT := result;
END_FUNCTION

FUNCTION INT_TO_BCD_WORD : WORD
  VAR_INPUT
    IN : INT;
  END_VAR
  IF IN < 0 OR IN > 9999 THEN
    INT_TO_BCD_WORD := 16#FFFF;
  ELSE
    INT_TO_BCD_WORD := DWORD_TO_WORD(DINT_TO_BCD_DWORD(INT_TO_DINT(IN)));
  END_IF;
END_FUNCTION

FUNCTION WORD_BCD_TO_INT : INT
  VAR_INPUT
    IN : WORD;
  END_VAR
  WORD_BCD_TO_INT := DINT_TO_INT(DWORD_BCD_TO_DINT(WORD_TO_DWORD(IN)));
END_FUNCTION

FUNCTION SINT_TO_BCD_BYTE : BYTE
  VAR_INPUT
    IN : SINT;
  END_VAR
  IF IN < 0 OR IN > 99 THEN
    SINT_TO_BCD_BYTE := 16#FF;
  ELSE
    SINT_TO_BCD_BYTE := DWORD_TO_BYTE(DINT_TO_BCD_DWORD(SINT_TO_DINT(IN)));
  END_IF;
END_FUNCTION

FUNCTION BYTE_BCD_TO_SINT : SINT
  VAR_INPUT
    IN : BYTE;
  END_VAR
  BYTE_BCD_TO_SINT := DINT_TO_SINT(DWORD_BCD_TO_DINT(BYTE_TO_DWORD(IN)));
END_FUNCTION

(* The short names that CODESYS, Machine Expert and IEC 61131-3 edition 2 use. *)

FUNCTION INT_TO_BCD : WORD
  VAR_INPUT
    IN : INT;
  END_VAR
  INT_TO_BCD := INT_TO_BCD_WORD(IN);
END_FUNCTION

FUNCTION BCD_TO_INT : INT
  VAR_INPUT
    IN : WORD;
  END_VAR
  BCD_TO_INT := WORD_BCD_TO_INT(IN);
END_FUNCTION
