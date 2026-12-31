(comment) @comment
(string) @string
(escape_sequence) @string.escape
(number) @number
(boolean) @boolean
(unit) @constant.builtin
(receiver) @variable.builtin
(placeholder) @variable.builtin

[
 "fn" "mut" "pub" "pkg" "use" "let" "const" "discard" "take" "type"
 "extend" "interface" "init" "within" "as" "if" "else" "while" "for"
 "loop" "break" "continue" "in" "match" "do" "try" "effects" "errors"
 "restrictions" "forbids" "alias" "derive" "where" "uses" "fails" "fail"
] @keyword
["and" "or" "+" "-" "*" "/" "//" "%" "=" "==" "<" ">" "<=" ">="
 "+=" "-=" "*=" "->" "=>" "|>" ".." "..=" "|"] @operator
["(" ")" "[" "]"] @punctuation.bracket
["," "." ":"] @punctuation.delimiter
["@" "_"] @variable.builtin

(identifier) @variable
(use_declaration (module_path (identifier) @module))
(type_path (identifier) @type)
(type_parameter name: (identifier) @type)
(type_declaration name: (identifier) @type)
(type_alias name: (identifier) @type)
(extension name: (identifier) @type)
(interface_declaration name: (identifier) @type)
(set_declaration name: (identifier) @type)
(associated_declaration (identifier) @type)
(associated_binding (identifier) @type)
(field_declaration name: (identifier) @property)
(variant_declaration name: (identifier) @constructor)
(function_declaration name: (identifier) @function)
(method_signature name: (identifier) @function)
(constant_declaration name: (identifier) @constant)
(parameter name: (identifier) @variable.parameter)
(closure_parameter name: (identifier) @variable.parameter)
(parameter label: (identifier) @property)
(closure_parameter label: (identifier) @property)
(argument label: (identifier) @property)
(pattern_field label: (identifier) @property)
(member_expression member: (identifier) @property)
(receiver_member member: (identifier) @property)
(call_expression function: (identifier) @function)
(call_expression function: (member_expression member: (identifier) @function))
(call_expression function: (receiver_member member: (identifier) @function))
((call_expression function: (identifier) @constructor)
 (#match? @constructor "^[A-Z]"))
((pattern (module_path (identifier) @constructor))
 (#match? @constructor "^[A-Z]"))

;; Generated from language.json by scripts/builtins.mjs
((identifier) @constant.builtin
 (#any-of? @constant.builtin
  "HalfEven" "None"))
((identifier) @constructor
 (#any-of? @constructor
  "Err" "Ok" "Some"))
((identifier) @type.builtin
 (#any-of? @type.builtin
  "Arguments" "Array" "Bool" "Bounds" "Buffer" "Byte"
  "Clock" "Console" "Decimal" "DivisionByZero" "Environment" "Float"
  "HeapAlloc" "Http" "InexactDivision" "InputError" "Int" "Invalid"
  "Map" "Native" "NativeError" "Network" "NonFinite" "Option"
  "Overflow" "PrecisionLoss" "Result" "Self" "String" "Unit"
  "View"))
((call_expression function: (identifier) @function.builtin)
 (#any-of? @function.builtin
  "print" "read_stdin"))
