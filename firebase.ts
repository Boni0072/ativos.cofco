import { initializeApp, getApps, cert, getApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { getAuth } from 'firebase-admin/auth';
import { config as loadDotenv } from 'dotenv';

if (process.env.NODE_ENV === "production") {
  loadDotenv();
}

let db;
let auth;

try {
  let app;
  if (!getApps().length) {
    if (process.env.NODE_ENV !== "production") {
      const expectedProjectId = "demo-oba-fase0";
      if (
        process.env.GCLOUD_PROJECT !== expectedProjectId ||
        !process.env.FIREBASE_AUTH_EMULATOR_HOST ||
        !process.env.FIRESTORE_EMULATOR_HOST
      ) {
        throw new Error(
          "Ambientes locais exigem Auth e Firestore Emulator no projeto demo-oba-fase0.",
        );
      }
      app = initializeApp({ projectId: expectedProjectId });
      console.info("Firebase Admin SDK conectado aos emuladores locais.");
    } else {
      let serviceAccountKey = process.env.FIREBASE_SERVICE_ACCOUNT_KEY;

      if (!serviceAccountKey) {
        throw new Error("FIREBASE_SERVICE_ACCOUNT_KEY não está configurada.");
      }

      if (serviceAccountKey.startsWith("'") && serviceAccountKey.endsWith("'")) {
        serviceAccountKey = serviceAccountKey.slice(1, -1);
      }

      let serviceAccount;
      try {
        serviceAccount = JSON.parse(serviceAccountKey);
      } catch {
        throw new Error("FIREBASE_SERVICE_ACCOUNT_KEY não contém JSON válido.");
      }

      if (serviceAccount.private_key) {
        serviceAccount.private_key = serviceAccount.private_key.replace(/\\n/g, "\n");
      }

      app = initializeApp({
        credential: cert(serviceAccount),
        projectId: "logistica-7343c",
        storageBucket: "logistica-7343c.firebasestorage.app",
      });
      console.info(`Firebase Admin SDK initialized for project ${app.options.projectId}.`);
    }
  } else {
    app = getApp();
  }

  db = getFirestore();
  auth = getAuth();

} catch (error) {
  const message = error instanceof Error ? error.message : "Erro desconhecido.";
  console.error("Falha ao inicializar Firebase Admin:", message);
  throw new Error(`Falha na inicialização do Firebase Admin: ${message}`);
}

export { db, auth };