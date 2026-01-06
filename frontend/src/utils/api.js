import axios from 'axios';

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL;
const API_BASE = `${BACKEND_URL}/api`;

// Create axios instance
const apiClient = axios.create({
  baseURL: API_BASE,
  timeout: 30000,
  headers: {
    'Content-Type': 'application/json',
  },
});

// Online/Offline detection
export const isOnline = () => {
  return navigator.onLine;
};

// Google Sheets API
export const fetchSheetData = async (sheetName) => {
  try {
    const response = await apiClient.get(`/sheets/${sheetName}`);
    return response.data;
  } catch (error) {
    console.error(`Error fetching sheet ${sheetName}:`, error);
    // Try cached data if online fetch fails
    return fetchCachedSheetData(sheetName);
  }
};

export const fetchCachedSheetData = async (sheetName) => {
  try {
    const response = await apiClient.get(`/cache/sheets/${sheetName}`);
    return response.data;
  } catch (error) {
    console.error(`Error fetching cached sheet ${sheetName}:`, error);
    throw error;
  }
};

// Google Drive API
export const fetchDriveFolder = async (folderId) => {
  try {
    const response = await apiClient.get(`/drive/folder/${folderId}`);
    return response.data;
  } catch (error) {
    console.error(`Error fetching Drive folder ${folderId}:`, error);
    // Try cached data if online fetch fails
    return fetchCachedDriveFolder(folderId);
  }
};

export const fetchCachedDriveFolder = async (folderId) => {
  try {
    const response = await apiClient.get(`/cache/drive/folder/${folderId}`);
    return response.data;
  } catch (error) {
    console.error(`Error fetching cached Drive folder ${folderId}:`, error);
    throw error;
  }
};

// Sync API
export const syncAllData = async () => {
  try {
    const response = await apiClient.post('/sync/all');
    return response.data;
  } catch (error) {
    console.error('Error syncing data:', error);
    throw error;
  }
};

export const getCacheStatus = async () => {
  try {
    const response = await apiClient.get('/cache/status');
    return response.data;
  } catch (error) {
    console.error('Error getting cache status:', error);
    throw error;
  }
};

export default apiClient;
