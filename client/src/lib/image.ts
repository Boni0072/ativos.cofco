export const convertImageToBase64 = (
  file: File,
  maxBase64Length = 450 * 1024
): Promise<string> => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onerror = () => reject(new Error("Não foi possível ler a imagem."));
  reader.onload = () => {
    if (typeof reader.result !== "string") {
      reject(new Error("Não foi possível converter a imagem."));
      return;
    }

    const image = new Image();
    image.onerror = () => reject(new Error("Não foi possível carregar a imagem."));
    image.onload = () => {
      const maxDimension = 1280;
      let scale = Math.min(1, maxDimension / Math.max(image.naturalWidth, image.naturalHeight));
      const canvas = document.createElement("canvas");

      for (let attempt = 0; attempt < 5; attempt++) {
        canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
        canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
        const context = canvas.getContext("2d");
        if (!context) {
          reject(new Error("Não foi possível processar a imagem."));
          return;
        }

        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        const base64 = canvas.toDataURL("image/jpeg", Math.max(0.5, 0.8 - attempt * 0.08));
        if (base64.length <= maxBase64Length) {
          resolve(base64);
          return;
        }
        scale *= 0.8;
      }

      reject(new Error("A imagem continua muito grande após a compactação."));
    };
    image.src = reader.result;
  };
  reader.readAsDataURL(file);
});
