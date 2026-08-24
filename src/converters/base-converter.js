export class BaseConverter {
  get category() {
    throw new Error('Must implement category getter');
  }

  get inputFormats() {
    throw new Error('Must implement inputFormats getter');
  }

  get outputFormats() {
    throw new Error('Must implement outputFormats getter');
  }

  async initialize() {}

  async convert(file, targetFormat, onProgress = () => {}) {
    throw new Error('Must implement convert()');
  }

  async dispose() {}
}
