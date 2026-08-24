class ConverterRegistry {
  #converters = new Map();
  #inputFormats = new Map();
  #outputFormats = new Map();
  #conversionMatrix = new Map();

  register(converter) {
    const { category, inputFormats, outputFormats } = converter;
    this.#converters.set(category, converter);

    for (const fmt of inputFormats) {
      this.#inputFormats.set(fmt.extension, { category, mimeTypes: fmt.mimeTypes });
    }

    this.#outputFormats.set(category, new Set(outputFormats));

    for (const input of inputFormats) {
      for (const output of outputFormats) {
        if (input.extension !== output) {
          this.#conversionMatrix.set(`${input.extension}->${output}`, converter);
        }
      }
    }
  }

  detectCategory(file) {
    const ext = file.name.split('.').pop().toLowerCase();
    const entry = this.#inputFormats.get(ext);
    if (entry) return { category: entry.category, extension: ext };

    for (const [extension, info] of this.#inputFormats) {
      if (info.mimeTypes.includes(file.type)) {
        return { category: info.category, extension };
      }
    }

    return null;
  }

  getOutputFormats(extension) {
    const entry = this.#inputFormats.get(extension);
    if (!entry) return [];
    const formats = this.#outputFormats.get(entry.category);
    if (!formats) return [];
    return [...formats].filter((f) => f !== extension);
  }

  getConverter(inputExt, outputExt) {
    return this.#conversionMatrix.get(`${inputExt}->${outputExt}`) || null;
  }

  getCategories() {
    return [...this.#converters.keys()];
  }

  getConverterByCategory(category) {
    return this.#converters.get(category) || null;
  }
}

export const registry = new ConverterRegistry();
