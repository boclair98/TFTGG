'use strict';

const path = require('node:path');

function developmentTestProfile(args, packaged) {
  // Packaged builds always use their real app profile; renderer cannot set this.
  if (packaged) return null;
  const values = args.filter((argument) => argument.startsWith('--test-user-data-dir='));
  if (values.length === 0) return null;
  const directory = values[0].slice('--test-user-data-dir='.length);
  if (values.length !== 1 || !path.isAbsolute(directory) || /[\u0000-\u001f\u007f]/u.test(directory)) {
    throw new Error('개발 테스트 프로필에는 정확한 절대 경로를 하나만 지정해야 합니다.');
  }
  return path.resolve(directory);
}

module.exports = { developmentTestProfile };
