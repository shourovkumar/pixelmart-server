import { MongoClient } from 'mongodb';
import { env } from '../config/env.js';

export const mongoClient = new MongoClient(env.MONGODB_URI, {
  serverSelectionTimeoutMS: 10000,
});

export const database = mongoClient.db(env.MONGODB_DB_NAME);

let isConnected = false;

export async function connectToDatabase(): Promise<void> {
  if (isConnected) {
    return;
  }

  await mongoClient.connect();

  await database.command({ ping: 1 });

  isConnected = true;

  console.log(`MongoDB connected successfully: ${database.databaseName}`);
}

export async function closeDatabase(): Promise<void> {
  if (!isConnected) {
    return;
  }

  await mongoClient.close();

  isConnected = false;

  console.log('MongoDB connection closed.');
}
