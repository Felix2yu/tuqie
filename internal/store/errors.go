package store

import (
	"errors"
	"fmt"
)

// InvalidInputError 表示上传内容本身不符合要求，可直接把文案展示给用户；
// 其它错误（磁盘/IO 故障等）应作为内部错误处理。
type InvalidInputError struct{ msg string }

func (e *InvalidInputError) Error() string { return e.msg }

func invalidf(format string, args ...any) error {
	return &InvalidInputError{msg: fmt.Sprintf(format, args...)}
}

// IsInvalidInput 判断 err 是否为可直接展示给用户的输入错误。
func IsInvalidInput(err error) bool {
	var v *InvalidInputError
	return errors.As(err, &v)
}
