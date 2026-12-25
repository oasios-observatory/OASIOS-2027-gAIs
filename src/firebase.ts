import { getFirestore } from "firebase/firestore";
import firebaseConfig from "../firebase-applet-config.json";
import { auth } from "./firebaseAuth";

export * from "./firebaseAuth";
export const db = getFirestore(auth.app, firebaseConfig.firestoreDatabaseId);
