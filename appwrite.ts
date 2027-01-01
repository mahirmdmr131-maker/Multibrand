/// <reference types="vite/client" />
import { Client, Databases, Account } from 'appwrite';

export const appwriteClient = new Client();

const getInitialConfig = () => {
  if (typeof localStorage !== 'undefined') {
    const ep = localStorage.getItem('am_appwrite_endpoint');
    const pid = localStorage.getItem('am_appwrite_project_id');
    const dbid = localStorage.getItem('am_appwrite_database_id');
    return {
      endpoint: ep || import.meta.env.VITE_APPWRITE_ENDPOINT || 'https://fra.cloud.appwrite.io/v1',
      projectId: pid || import.meta.env.VITE_APPWRITE_PROJECT_ID || '6a71750b0038dd925240',
      databaseId: dbid || import.meta.env.VITE_APPWRITE_DATABASE_ID || 'default'
    };
  }
  return {
    endpoint: import.meta.env.VITE_APPWRITE_ENDPOINT || 'https://fra.cloud.appwrite.io/v1',
    projectId: import.meta.env.VITE_APPWRITE_PROJECT_ID || '6a71750b0038dd925240',
    databaseId: import.meta.env.VITE_APPWRITE_DATABASE_ID || 'default'
  };
};

const initialConfig = getInitialConfig();

export let currentEndpoint = initialConfig.endpoint;
export let currentProjectId = initialConfig.projectId;
export let DATABASE_ID = initialConfig.databaseId;

appwriteClient
  .setEndpoint(currentEndpoint)
  .setProject(currentProjectId);

export let account = new Account(appwriteClient);
export let databases = new Databases(appwriteClient);
export const isAppwriteEnabled = true;

export const setAppwriteRuntimeConfig = (endpoint: string, projectId: string, databaseId: string) => {
  currentEndpoint = endpoint.trim() || 'https://fra.cloud.appwrite.io/v1';
  currentProjectId = projectId.trim() || '6a71750b0038dd925240';
  DATABASE_ID = databaseId.trim() || 'default';

  if (typeof localStorage !== 'undefined') {
    localStorage.setItem('am_appwrite_endpoint', currentEndpoint);
    localStorage.setItem('am_appwrite_project_id', currentProjectId);
    localStorage.setItem('am_appwrite_database_id', DATABASE_ID);
  }

  appwriteClient
    .setEndpoint(currentEndpoint)
    .setProject(currentProjectId);

  account = new Account(appwriteClient);
  databases = new Databases(appwriteClient);
};
