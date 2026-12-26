from typing import List, Dict

from motor.motor_asyncio import AsyncIOMotorClient

from app.logging_setup import client

log = client()


class MongoClient:
    """Thin async wrapper over MongoDB used as the source-of-truth config store."""

    def __init__(self, uri: str, db_name: str, collection_name: str) -> None:
        self._client = AsyncIOMotorClient(uri)
        self._collection = self._client[db_name][collection_name]

    async def fetch_all_configs(self) -> List[Dict[str, str]]:
        """Retrieve all configuration documents from MongoDB."""
        configs: List[Dict[str, str]] = []
        try:
            cursor = self._collection.find(
                {}, {"_id": 0, "project": 1, "key": 1, "value": 1}
            )
            async for document in cursor:
                configs.append(document)
        except Exception as e:
            log.error("mongo fetch failed error=%s", e)
            raise
        return configs

    async def insert_config(self, project: str, key: str, value: str) -> bool:
        """Insert a new (project, key, value) document if it does not exist.

        Returns False when the document already exists so callers can
        reject duplicates without overwriting the existing value.
        """
        try:
            result = await self._collection.update_one(
                {"project": project, "key": key},
                {"$setOnInsert": {"project": project, "key": key, "value": value}},
                upsert=True,
            )
            inserted = result.upserted_id is not None
            log.info("mongo insert ok project=%s key=%s inserted=%s", project, key, inserted)
            return inserted
        except Exception as e:
            log.error("mongo insert failed project=%s key=%s error=%s", project, key, e)
            raise

    async def update_config(self, project: str, key: str, value: str) -> bool:
        """Update an existing document without creating it.

        Returns False when no matching document exists.
        """
        try:
            result = await self._collection.update_one(
                {"project": project, "key": key},
                {"$set": {"value": value}},
                upsert=False,
            )
            updated = result.matched_count > 0
            log.info("mongo update ok project=%s key=%s updated=%s", project, key, updated)
            return updated
        except Exception as e:
            log.error("mongo update failed project=%s key=%s error=%s", project, key, e)
            raise

    async def delete_config(self, project: str, key: str) -> None:
        """Remove a (project, key) document from MongoDB.

        No-op if it doesn't exist — mirrors the upsert's tolerance so
        callers can use it idempotently.
        """
        try:
            await self._collection.delete_one({"project": project, "key": key})
            log.info("mongo delete ok project=%s key=%s", project, key)
        except Exception as e:
            log.error("mongo delete failed project=%s key=%s error=%s", project, key, e)
            raise

    async def close(self) -> None:
        """Close the MongoDB connection."""
        self._client.close()