from fastapi import FastAPI, APIRouter, HTTPException
from dotenv import load_dotenv
from starlette.middleware.cors import CORSMiddleware
from motor.motor_asyncio import AsyncIOMotorClient
import os
import logging
from pathlib import Path
from pydantic import BaseModel, Field, ConfigDict
from typing import List, Optional, Dict, Any
import uuid
from datetime import datetime, timezone
import httpx
import json

ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / '.env')

# MongoDB connection
mongo_url = os.environ['MONGO_URL']
client = AsyncIOMotorClient(mongo_url)
db = client[os.environ['DB_NAME']]

# Google API Configuration
GOOGLE_API_KEY = os.environ.get('GOOGLE_API_KEY', '')
GOOGLE_SHEET_ID = os.environ.get('GOOGLE_SHEET_ID', '')

# Create the main app without a prefix
app = FastAPI()

# Create a router with the /api prefix
api_router = APIRouter(prefix="/api")

# Configure logging
logging.basicConfig(
    level=logging.INFO,
    format='%(asctime)s - %(name)s - %(levelname)s - %(message)s'
)
logger = logging.getLogger(__name__)


# ==================== Models ====================
class StatusCheck(BaseModel):
    model_config = ConfigDict(extra="ignore")
    
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    client_name: str
    timestamp: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))


class StatusCheckCreate(BaseModel):
    client_name: str


class CacheData(BaseModel):
    resource_type: str
    resource_id: str
    data: Dict[str, Any]
    cached_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))


# ==================== Google Sheets API ====================
def get_sheet_url(sheet_name: str) -> str:
    """Generate Google Sheets API URL"""
    return f"https://docs.google.com/spreadsheets/d/{GOOGLE_SHEET_ID}/gviz/tq?tqx=out:json&sheet={sheet_name}"


async def fetch_sheet_data(sheet_name: str) -> List[Dict[str, Any]]:
    """Fetch data from Google Sheets"""
    try:
        async with httpx.AsyncClient() as client:
            response = await client.get(get_sheet_url(sheet_name), timeout=30.0)
            response.raise_for_status()
            
            text = response.text
            # Remove the JavaScript wrapper
            json_str = text[47:-2]
            data = json.loads(json_str)
            
            if 'table' not in data or 'rows' not in data['table']:
                return []
            
            headers = [col.get('label', '') for col in data['table']['cols']]
            rows = []
            
            for row in data['table']['rows']:
                obj = {}
                for i, cell in enumerate(row['c']):
                    obj[headers[i]] = cell['v'] if cell else ''
                rows.append(obj)
            
            return rows
    except Exception as e:
        logger.error(f"Error fetching sheet data: {e}")
        raise HTTPException(status_code=500, detail=f"Failed to fetch sheet data: {str(e)}")


# ==================== Google Drive API ====================
async def fetch_drive_folder(folder_id: str) -> Dict[str, Any]:
    """Fetch files and folders from Google Drive"""
    try:
        url = f"https://www.googleapis.com/drive/v3/files?q='{folder_id}'+in+parents&fields=files(id,name,mimeType,thumbnailLink,webViewLink,iconLink)&key={GOOGLE_API_KEY}"
        
        async with httpx.AsyncClient() as client:
            response = await client.get(url, timeout=30.0)
            response.raise_for_status()
            
            data = response.json()
            
            folders = [f for f in data.get('files', []) if f.get('mimeType') == 'application/vnd.google-apps.folder']
            files = [f for f in data.get('files', []) if f.get('mimeType') != 'application/vnd.google-apps.folder']
            
            return {'folders': folders, 'files': files}
    except Exception as e:
        logger.error(f"Error fetching Drive folder: {e}")
        raise HTTPException(status_code=500, detail=f"Failed to fetch Drive folder: {str(e)}")


# ==================== Caching Functions ====================
async def cache_resource(resource_type: str, resource_id: str, data: Any):
    """Cache resource data to MongoDB"""
    try:
        cache_doc = {
            'resource_type': resource_type,
            'resource_id': resource_id,
            'data': data,
            'cached_at': datetime.now(timezone.utc).isoformat()
        }
        
        await db.cache.update_one(
            {'resource_type': resource_type, 'resource_id': resource_id},
            {'$set': cache_doc},
            upsert=True
        )
        logger.info(f"Cached {resource_type}: {resource_id}")
    except Exception as e:
        logger.error(f"Error caching resource: {e}")


async def get_cached_resource(resource_type: str, resource_id: str) -> Optional[Dict[str, Any]]:
    """Get cached resource from MongoDB"""
    try:
        cache_doc = await db.cache.find_one(
            {'resource_type': resource_type, 'resource_id': resource_id},
            {'_id': 0}
        )
        return cache_doc
    except Exception as e:
        logger.error(f"Error getting cached resource: {e}")
        return None


# ==================== API Routes ====================

@api_router.get("/")
async def root():
    return {"message": "MDRRMO Dashboard API"}


@api_router.get("/health")
async def health_check():
    return {
        "status": "healthy",
        "timestamp": datetime.now(timezone.utc).isoformat()
    }


# ==================== Google Sheets Routes ====================

@api_router.get("/sheets/{sheet_name}")
async def get_sheet_data(sheet_name: str):
    """Get data from Google Sheets with caching"""
    try:
        # Try to fetch fresh data
        data = await fetch_sheet_data(sheet_name)
        
        # Cache the data
        await cache_resource('sheet', sheet_name, data)
        
        return {
            'success': True,
            'data': data,
            'cached': False,
            'timestamp': datetime.now(timezone.utc).isoformat()
        }
    except Exception as e:
        # If fetch fails, try to return cached data
        logger.warning(f"Failed to fetch sheet data, trying cache: {e}")
        cached = await get_cached_resource('sheet', sheet_name)
        
        if cached:
            return {
                'success': True,
                'data': cached.get('data', []),
                'cached': True,
                'cached_at': cached.get('cached_at'),
                'timestamp': datetime.now(timezone.utc).isoformat()
            }
        
        raise HTTPException(status_code=500, detail="Failed to fetch data and no cache available")


@api_router.get("/cache/sheets/{sheet_name}")
async def get_cached_sheet_data(sheet_name: str):
    """Get cached sheet data for offline access"""
    cached = await get_cached_resource('sheet', sheet_name)
    
    if not cached:
        raise HTTPException(status_code=404, detail="No cached data available")
    
    return {
        'success': True,
        'data': cached.get('data', []),
        'cached_at': cached.get('cached_at'),
        'timestamp': datetime.now(timezone.utc).isoformat()
    }


# ==================== Google Drive Routes ====================

@api_router.get("/drive/folder/{folder_id}")
async def get_drive_folder(folder_id: str):
    """Get Google Drive folder contents with caching"""
    try:
        # Try to fetch fresh data
        data = await fetch_drive_folder(folder_id)
        
        # Cache the data
        await cache_resource('drive_folder', folder_id, data)
        
        return {
            'success': True,
            'data': data,
            'cached': False,
            'timestamp': datetime.now(timezone.utc).isoformat()
        }
    except Exception as e:
        # If fetch fails, try to return cached data
        logger.warning(f"Failed to fetch Drive folder, trying cache: {e}")
        cached = await get_cached_resource('drive_folder', folder_id)
        
        if cached:
            return {
                'success': True,
                'data': cached.get('data', {'folders': [], 'files': []}),
                'cached': True,
                'cached_at': cached.get('cached_at'),
                'timestamp': datetime.now(timezone.utc).isoformat()
            }
        
        raise HTTPException(status_code=500, detail="Failed to fetch data and no cache available")


@api_router.get("/cache/drive/folder/{folder_id}")
async def get_cached_drive_folder(folder_id: str):
    """Get cached Drive folder data for offline access"""
    cached = await get_cached_resource('drive_folder', folder_id)
    
    if not cached:
        raise HTTPException(status_code=404, detail="No cached data available")
    
    return {
        'success': True,
        'data': cached.get('data', {'folders': [], 'files': []}),
        'cached_at': cached.get('cached_at'),
        'timestamp': datetime.now(timezone.utc).isoformat()
    }


# ==================== Sync Routes ====================

@api_router.post("/sync/all")
async def sync_all_data():
    """Sync all data from Google Sheets and Drive"""
    try:
        results = {
            'sheets': {},
            'drive_folders': {}
        }
        
        # Sync all sheets
        sheet_names = ['supply', 'event', 'contact']
        for sheet_name in sheet_names:
            try:
                data = await fetch_sheet_data(sheet_name)
                await cache_resource('sheet', sheet_name, data)
                results['sheets'][sheet_name] = 'success'
            except Exception as e:
                results['sheets'][sheet_name] = f'failed: {str(e)}'
        
        # Sync critical Drive folders
        drive_folders = {
            'documents': '15_xiFeXu_vdIe2CYrjGaRCAho2OqhGvo',
            'photos': '1O1WlCjMvZ5lVcrOIGNMlBY4ZuQ-zEarg',
            'panorama': '1tsbcsTEfg5RLHLJLYXR41avy9SrajsqM',
            'administrative': '1Wh2wSQuyzHiz25Vbr4ICETj18RRUEpvi',
            'topographic': '1Y01dJR_YJdixvsi_B9Xs7nQaXD31_Yn2',
            'hazards': '16xy_oUAr6sWb3JE9eNrxYJdAMDRKGYLn',
            'denr': '1yQmtrKfKiMOFA933W0emzeGoexMpUDGM',
            'other': '1MI1aO_-gQwsRbSJsfHY2FI4AOz9Jney1'
        }
        
        for folder_name, folder_id in drive_folders.items():
            try:
                data = await fetch_drive_folder(folder_id)
                await cache_resource('drive_folder', folder_id, data)
                results['drive_folders'][folder_name] = 'success'
            except Exception as e:
                results['drive_folders'][folder_name] = f'failed: {str(e)}'
        
        return {
            'success': True,
            'results': results,
            'timestamp': datetime.now(timezone.utc).isoformat()
        }
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Sync failed: {str(e)}")


@api_router.get("/cache/status")
async def get_cache_status():
    """Get cache status and last sync times"""
    try:
        cached_items = await db.cache.find({}, {'_id': 0, 'resource_type': 1, 'resource_id': 1, 'cached_at': 1}).to_list(100)
        
        return {
            'success': True,
            'cached_items': cached_items,
            'total_cached': len(cached_items),
            'timestamp': datetime.now(timezone.utc).isoformat()
        }
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to get cache status: {str(e)}")


# ==================== Status Check Routes (Original) ====================

@api_router.post("/status", response_model=StatusCheck)
async def create_status_check(input: StatusCheckCreate):
    status_dict = input.model_dump()
    status_obj = StatusCheck(**status_dict)
    
    doc = status_obj.model_dump()
    doc['timestamp'] = doc['timestamp'].isoformat()
    
    _ = await db.status_checks.insert_one(doc)
    return status_obj


@api_router.get("/status", response_model=List[StatusCheck])
async def get_status_checks():
    status_checks = await db.status_checks.find({}, {"_id": 0}).to_list(1000)
    
    for check in status_checks:
        if isinstance(check['timestamp'], str):
            check['timestamp'] = datetime.fromisoformat(check['timestamp'])
    
    return status_checks


# Include the router in the main app
app.include_router(api_router)

app.add_middleware(
    CORSMiddleware,
    allow_credentials=True,
    allow_origins=os.environ.get('CORS_ORIGINS', '*').split(','),
    allow_methods=["*"],
    allow_headers=["*"],
)

@app.on_event("shutdown")
async def shutdown_db_client():
    client.close()
