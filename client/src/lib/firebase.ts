import { initializeApp } from "firebase/app";
import { connectAuthEmulator, getAuth } from "firebase/auth";
import { getFirestore } from "firebase/firestore";
import { connectFunctionsEmulator, getFunctions } from "firebase/functions";
import { connectFirestoreEmulator } from "firebase/firestore";
import { getStorage } from "firebase/storage";

// Your web app's Firebase configuration
const firebaseConfig = {
  apiKey: "AIzaSyBbPI2AqWQ1CZi7qOzmZuc8Hd1XxA5bTMw",
  authDomain: "logistica-7343c.firebaseapp.com",
  databaseURL: "https://logistica-7343c-default-rtdb.firebaseio.com",
  projectId: "logistica-7343c",
  storageBucket: "logistica-7343c.firebasestorage.app",
  messagingSenderId: "32263281959",
  appId: "11:32263281959:web:c7cd321d1bbab7784a5d02"
};

const useEmulators = import.meta.env.DEV;
const app = initializeApp({
  ...(useEmulators
    ? {
        apiKey: "demo-api-key",
        authDomain: "localhost",
        projectId: "demo-oba-fase0",
        storageBucket: "demo-oba-fase0.appspot.com",
        appId: "1:000000000000:web:demo",
      }
    : firebaseConfig),
});
const auth = getAuth(app);
const db = getFirestore(app);
const functions = getFunctions(app, "us-central1");
const storage = getStorage(app);

if (useEmulators) {
  connectAuthEmulator(auth, "http://127.0.0.1:9099", {
    disableWarnings: true,
  });
  connectFirestoreEmulator(db, "127.0.0.1", 8080);
  connectFunctionsEmulator(functions, "127.0.0.1", 5001);
}

export { app, auth, db, functions, storage };