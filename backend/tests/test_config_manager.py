"""Test ConfigService."""
import pytest
from unittest.mock import patch

from app.core.models import CacheStats
from unittest.mock import AsyncMock, MagicMock

from app.database.models.config import ConfigModel
from app.database.repositories.config import (
    ConfigAlreadyExists,
    ConfigNotFound,
    ConfigRepository,
)
from app.services.config_service import ConfigService


class TestConfigService:
    """Tests for ConfigService."""

    @pytest.fixture
    def config_service(self, mock_mongo_client, mock_config_repository):
        """Create a ConfigService with mocked dependencies."""
        with patch("app.services.config_service.MongoClient", return_value=mock_mongo_client):
            with patch(
                "app.services.config_service.ConfigRepository",
                return_value=mock_config_repository,
            ):
                service = ConfigService()
                yield service

    @pytest.mark.asyncio
    async def test_sync_from_remote_with_empty_mongo(
        self, config_service, mock_mongo_client, mock_config_repository
    ):
        """Test sync with no configs in MongoDB."""
        mock_mongo_client.fetch_all_configs.return_value = []

        await config_service.sync_from_remote()

        mock_mongo_client.fetch_all_configs.assert_called_once()
        mock_config_repository.upsert.assert_not_called()
        mock_config_repository.delete_stale.assert_called_once_with([])

    @pytest.mark.asyncio
    async def test_sync_skips_wiping_non_empty_cache_on_empty_mongo(
        self, config_service, mock_mongo_client, mock_config_repository
    ):
        """Empty Mongo response must not wipe a populated cache by default."""
        mock_mongo_client.fetch_all_configs.return_value = []
        mock_config_repository.stats.return_value = {
            "projects_loaded": 3,
            "cache_keys_total": 10,
        }

        await config_service.sync_from_remote()

        mock_config_repository.delete_stale.assert_not_called()

    @pytest.mark.asyncio
    async def test_sync_allows_wiping_cache_when_forced(
        self, config_service, mock_mongo_client, mock_config_repository
    ):
        """allow_empty=True permits clearing a populated cache."""
        mock_mongo_client.fetch_all_configs.return_value = []
        mock_config_repository.stats.return_value = {
            "projects_loaded": 3,
            "cache_keys_total": 10,
        }

        await config_service.sync_from_remote(allow_empty=True)

        mock_config_repository.delete_stale.assert_called_once_with([])

    @pytest.mark.asyncio
    async def test_create_existing_key_does_not_touch_mongo(
        self, config_service, mock_mongo_client, mock_config_repository
    ):
        """Create on an existing cache key raises 409 without writing Mongo."""
        mock_config_repository.get_value.return_value = "existing"

        with pytest.raises(ConfigAlreadyExists):
            await config_service.create_config("my-project", "api_key", "new")

        mock_mongo_client.insert_config.assert_not_called()
        mock_config_repository.create.assert_not_called()

    @pytest.mark.asyncio
    async def test_create_existing_mongo_doc_does_not_touch_cache(
        self, config_service, mock_mongo_client, mock_config_repository
    ):
        """If Mongo refuses the insert (already exists), cache is untouched."""
        mock_config_repository.get_value.return_value = None
        mock_mongo_client.insert_config.return_value = False

        with pytest.raises(ConfigAlreadyExists):
            await config_service.create_config("my-project", "api_key", "new")

        mock_config_repository.create.assert_not_called()

    @pytest.mark.asyncio
    async def test_update_missing_key_does_not_touch_mongo(
        self, config_service, mock_mongo_client, mock_config_repository
    ):
        """Update on a missing cache key raises 404 without writing Mongo."""
        mock_config_repository.get_value.return_value = None

        with pytest.raises(ConfigNotFound):
            await config_service.update_config("my-project", "api_key", "new")

        mock_mongo_client.update_config.assert_not_called()
        mock_config_repository.update.assert_not_called()

    @pytest.mark.asyncio
    async def test_update_missing_mongo_doc_does_not_touch_cache(
        self, config_service, mock_mongo_client, mock_config_repository
    ):
        """If Mongo has no matching doc, cache is not updated."""
        mock_config_repository.get_value.return_value = "old"
        mock_mongo_client.update_config.return_value = False

        with pytest.raises(ConfigNotFound):
            await config_service.update_config("my-project", "api_key", "new")

        mock_config_repository.update.assert_not_called()

    @pytest.mark.asyncio
    async def test_sync_from_remote_with_configs(
        self,
        config_service,
        mock_mongo_client,
        mock_config_repository,
        sample_mongo_configs,
    ):
        """Test sync with configs in MongoDB."""
        mock_mongo_client.fetch_all_configs.return_value = sample_mongo_configs

        await config_service.sync_from_remote()

        mock_mongo_client.fetch_all_configs.assert_called_once()
        mock_config_repository.upsert.assert_called_once()
        upsert_arg = mock_config_repository.upsert.call_args[0][0]
        assert len(upsert_arg) == 3
        mock_config_repository.delete_stale.assert_called_once()

    @pytest.mark.asyncio
    async def test_sync_handles_duplicate_project_key_pairs(
        self, config_service, mock_mongo_client, mock_config_repository
    ):
        """Test that duplicate (project, key) pairs are deduplicated."""
        mock_mongo_client.fetch_all_configs.return_value = [
            {"project": "proj", "key": "key1", "value": "val1"},
            {"project": "proj", "key": "key1", "value": "val2"},
            {"project": "proj", "key": "key1", "value": "val3"},
        ]

        await config_service.sync_from_remote()

        upsert_arg = mock_config_repository.upsert.call_args[0][0]
        assert len(upsert_arg) == 1
        assert upsert_arg[0] == ("proj", "key1", "val1")  # First value is kept

    @pytest.mark.asyncio
    async def test_get_config_returns_value(
        self, config_service, mock_config_repository
    ):
        """Test get_config returns value from MySQL."""
        mock_config_repository.get_value.return_value = "test-value"

        result = await config_service.get_config("my-project", "api_key")

        mock_config_repository.get_value.assert_called_once_with("my-project", "api_key")
        assert result == "test-value"

    @pytest.mark.asyncio
    async def test_get_config_returns_none_when_not_found(
        self, config_service, mock_config_repository
    ):
        """Test get_config returns None when config not found."""
        mock_config_repository.get_value.return_value = None

        result = await config_service.get_config("nonexistent", "key")

        assert result is None

    @pytest.mark.asyncio
    async def test_get_stats_returns_cache_stats(
        self, config_service, mock_config_repository
    ):
        """Test get_stats returns CacheStats."""
        mock_config_repository.stats.return_value = {
            "projects_loaded": 5,
            "cache_keys_total": 100,
        }

        result = await config_service.get_stats()

        mock_config_repository.stats.assert_called_once()
        assert isinstance(result, CacheStats)
        assert result.projects_loaded == 5
        assert result.cache_keys_total == 100

    @pytest.mark.asyncio
    async def test_close_calls_mongo_client(
        self, config_service, mock_mongo_client
    ):
        """Test close() closes the MongoDB connection."""
        await config_service.close()

        mock_mongo_client.close.assert_called_once()

    @pytest.mark.asyncio
    async def test_delete_config_removes_from_mongo_then_repo(
        self, config_service, mock_mongo_client, mock_config_repository
    ):
        """Successful delete hits Mongo first, then the repo cache."""
        mock_config_repository.get_value.return_value = "stale"

        deleted = await config_service.delete_config("my-project", "api_key")

        assert deleted is True
        mock_mongo_client.delete_config.assert_awaited_once_with(
            "my-project", "api_key"
        )
        mock_config_repository.delete.assert_awaited_once_with(
            "my-project", "api_key"
        )

    @pytest.mark.asyncio
    async def test_delete_config_raises_when_missing(
        self, config_service, mock_mongo_client, mock_config_repository
    ):
        """Missing config raises ConfigNotFound; Mongo is not touched."""
        mock_config_repository.get_value.return_value = None

        with pytest.raises(ConfigNotFound):
            await config_service.delete_config("my-project", "missing")

        mock_mongo_client.delete_config.assert_not_called()
        mock_config_repository.delete.assert_not_called()

    @pytest.mark.asyncio
    async def test_delete_config_propagates_mongo_failure(
        self, config_service, mock_mongo_client, mock_config_repository
    ):
        """If Mongo delete raises, repo delete must not run."""
        mock_config_repository.get_value.return_value = "stale"
        mock_mongo_client.delete_config.side_effect = RuntimeError("mongo down")

        with pytest.raises(RuntimeError):
            await config_service.delete_config("my-project", "api_key")

        mock_config_repository.delete.assert_not_called()

class TestDeleteStale:
    """Tests for ConfigRepository.delete_stale."""

    @pytest.mark.asyncio
    async def test_delete_stale_with_more_than_500_keys(self, monkeypatch):
        """Only rows not in current_keys are deleted, across multiple batches."""
        existing = [
            {"id": i, "project": "p", "config_key": f"k{i}"}
            for i in range(1600)
        ]
        current = [("p", f"k{i}") for i in range(600, 1600)]

        all_qs = MagicMock()
        all_qs.values = AsyncMock(return_value=existing)
        filter_mock = MagicMock()
        filter_mock.delete = AsyncMock()
        filter_cls = MagicMock(return_value=filter_mock)
        monkeypatch.setattr(ConfigModel, "all", MagicMock(return_value=all_qs))
        monkeypatch.setattr(ConfigModel, "filter", filter_cls)

        await ConfigRepository().delete_stale(current)

        assert filter_mock.delete.await_count == 2
        deleted_ids = [
            call.kwargs["id__in"]
            for call in filter_cls.call_args_list
        ]
        flat = [i for batch in deleted_ids for i in batch]
        assert flat == list(range(600))
