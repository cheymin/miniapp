// Copyright (C) 2025 Langning Chen
//
// This file is part of miniapp.
//
// miniapp is free software: you can redistribute it and/or modify
// it under the terms of the GNU General Public License as published by
// the Free Software Foundation, either version 3 of the License, or
// (at your option) any later version.
//
// miniapp is distributed in the hope that it will be useful,
// but WITHOUT ANY WARRANTY; without even the implied warranty of
// MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
// GNU General Public License for more details.
//
// You should have received a copy of the GNU General Public License
// along with miniapp.  If not, see <https://www.gnu.org/licenses/>.

#include "ConversationManager.hpp"
#include "strUtils.hpp"
#include "Database/Database.hpp"
#include <algorithm>
#include <cerrno>
#include <chrono>
#include <cstdio>
#include <cstring>
#include <dirent.h>
#include <stdexcept>
#include <sys/stat.h>
#include <sys/types.h>
#include <unordered_map>
#include <unistd.h>
#include <vector>

namespace
{
long long nowSeconds()
{
    return std::chrono::duration_cast<std::chrono::seconds>(
               std::chrono::system_clock::now().time_since_epoch())
        .count();
}

long long nowMillis()
{
    return std::chrono::duration_cast<std::chrono::milliseconds>(
               std::chrono::system_clock::now().time_since_epoch())
        .count();
}

std::string normalizeBaseUrl(const std::string &value)
{
    std::string url = value;
    while (!url.empty() && (url.back() == ' ' || url.back() == '\n' || url.back() == '\r'))
        url.pop_back();
    if (url.empty())
        return url;
    if (url.back() != '/')
        url += '/';
    return url;
}

bool ensureDir(const std::string &path)
{
    if (path.empty())
        return false;
    if (::mkdir(path.c_str(), 0755) == 0)
        return true;
    if (errno == EEXIST)
    {
        struct stat st;
        return ::stat(path.c_str(), &st) == 0 && S_ISDIR(st.st_mode);
    }
    return false;
}

std::string asString(const std::unordered_map<std::string, std::string> &row, const std::string &key, const std::string &fallback = "")
{
    auto it = row.find(key);
    return it == row.end() ? fallback : it->second;
}

std::string jsonString(const nlohmann::json &obj, const char *key, const std::string &fallback = "")
{
    if (!obj.is_object() || !obj.contains(key)) return fallback;
    const auto &value = obj[key];
    if (value.is_string()) return value.get<std::string>();
    return fallback;
}

long long jsonInt64(const nlohmann::json &obj, const char *key, long long fallback = 0)
{
    if (!obj.is_object() || !obj.contains(key)) return fallback;
    const auto &value = obj[key];
    if (value.is_number_integer()) return value.get<long long>();
    if (value.is_number_unsigned()) return static_cast<long long>(value.get<unsigned long long>());
    if (value.is_number_float()) return static_cast<long long>(value.get<double>());
    if (value.is_string())
    {
        try { return std::stoll(value.get<std::string>()); } catch (...) { return fallback; }
    }
    return fallback;
}

int jsonInt(const nlohmann::json &obj, const char *key, int fallback = 0)
{
    return static_cast<int>(jsonInt64(obj, key, fallback));
}

bool isLegacyDbFile(const std::string &path)
{
    if (path.empty()) return false;
    struct stat st;
    if (::stat(path.c_str(), &st) != 0 || !S_ISREG(st.st_mode) || st.st_size <= 0)
        return false;
    sqlite3 *db = nullptr;
    if (sqlite3_open(path.c_str(), &db) != SQLITE_OK)
    {
        if (db) sqlite3_close(db);
        return false;
    }
    bool ok = false;
    sqlite3_stmt *stmt = nullptr;
    const char *sql = "SELECT name FROM sqlite_master WHERE type='table' "
                      "AND name IN ('conversations','conversation_nodes','api_settings')";
    if (sqlite3_prepare_v2(db, sql, -1, &stmt, nullptr) == SQLITE_OK)
    {
        if (sqlite3_step(stmt) == SQLITE_ROW) ok = true;
        sqlite3_finalize(stmt);
    }
    sqlite3_close(db);
    return ok;
}

void scanLegacyDir(const std::string &dirPath, std::string &found)
{
    if (!found.empty()) return;
    DIR *dir = ::opendir(dirPath.c_str());
    if (!dir) return;
    struct dirent *entry = nullptr;
    while ((entry = ::readdir(dir)) != nullptr)
    {
        std::string name = entry->d_name;
        if (name == "." || name == "..") continue;
        if (name.size() < 3 || name.compare(name.size() - 3, 3, ".db") != 0) continue;
        std::string full = dirPath + "/" + name;
        if (isLegacyDbFile(full))
        {
            found = full;
            break;
        }
    }
    ::closedir(dir);
}

std::string findLegacyDatabase(const std::string &primaryPath)
{
    if (isLegacyDbFile(primaryPath)) return primaryPath;
    const std::string candidates[] = {
        "/userdisk/database/langningchen-ai.db",
        "/userdisk/database/ai.db",
        "/userdisk/database/chat.db",
        "/userdisk/.langningchen/ai.db",
        "/userdisk/.langningchen/langningchen-ai.db",
        "/userdisk/langningchen-ai.db",
    };
    for (const auto &path : candidates)
    {
        if (isLegacyDbFile(path)) return path;
    }
    std::string found;
    scanLegacyDir("/userdisk/database", found);
    if (found.empty()) scanLegacyDir("/userdisk/.langningchen", found);
    if (found.empty()) scanLegacyDir("/userdisk/.cheymin", found);
    return found;
}
} // namespace

ConversationManager::ConversationManager()
{
    ensureChatDir();
}

void ConversationManager::ensureChatDir() const
{
    ensureDir("/userdisk/.cheymin");
    ensureDir(chatDir);
}

std::string ConversationManager::conversationPath(const std::string &conversationId) const
{
    return chatDir + "/" + conversationId + ".json";
}

nlohmann::json ConversationManager::readJsonFile(const std::string &path, bool *ok) const
{
    if (ok)
        *ok = false;
    FILE *file = ::fopen(path.c_str(), "rb");
    if (!file)
        return nlohmann::json::object();
    if (::fseek(file, 0, SEEK_END) != 0)
    {
        ::fclose(file);
        return nlohmann::json::object();
    }
    long length = ::ftell(file);
    if (length <= 0 || length > 32 * 1024 * 1024)
    {
        ::fclose(file);
        return nlohmann::json::object();
    }
    ::fseek(file, 0, SEEK_SET);
    std::string buffer;
    buffer.resize(static_cast<size_t>(length));
    size_t readBytes = ::fread(&buffer[0], 1, static_cast<size_t>(length), file);
    ::fclose(file);
    if (readBytes == 0)
        return nlohmann::json::object();
    buffer.resize(readBytes);
    try
    {
        nlohmann::json data = nlohmann::json::parse(buffer);
        if (ok)
            *ok = true;
        return data;
    }
    catch (...)
    {
        return nlohmann::json::object();
    }
}

void ConversationManager::writeJsonFile(const std::string &path, const nlohmann::json &data) const
{
    ensureChatDir();
    std::string tempPath = path + ".tmp";
    const std::string content = data.dump(2);
    FILE *file = ::fopen(tempPath.c_str(), "wb");
    if (!file)
        throw std::runtime_error("无法写入 JSON 文件: " + path);
    size_t written = ::fwrite(content.data(), 1, content.size(), file);
    bool flushed = ::fflush(file) == 0;
    ::fclose(file);
    if (written != content.size() || !flushed)
    {
        ::remove(tempPath.c_str());
        throw std::runtime_error("写入 JSON 失败: " + path);
    }
    if (::rename(tempPath.c_str(), path.c_str()) != 0)
    {
        ::remove(path.c_str());
        if (::rename(tempPath.c_str(), path.c_str()) != 0)
        {
            ::remove(tempPath.c_str());
            throw std::runtime_error("替换 JSON 文件失败: " + path);
        }
    }
}

bool ConversationManager::hasLegacyData() const
{
    return !findLegacyDatabase(legacyDbPath).empty();
}

nlohmann::json ConversationManager::migrateLegacy()
{
    std::lock_guard<std::mutex> lock(dbMutex);
    nlohmann::json result = {
        {"migrated", false},
        {"conversations", 0},
        {"nodes", 0},
        {"settings", false},
    };
    const std::string dbPath = findLegacyDatabase(legacyDbPath);
    if (dbPath.empty())
        return result;

    ensureChatDir();
    // 清理尚未产生消息的空对话（例如初始化时自动创建的默认对话）
    // 先收集再删除，避免遍历目录时修改目录导致崩溃
    std::vector<std::string> emptyFiles;
    try
    {
        DIR *dir = ::opendir(chatDir.c_str());
        if (dir)
        {
            struct dirent *entry = nullptr;
            while ((entry = ::readdir(dir)) != nullptr)
            {
                std::string name = entry->d_name;
                if (name.size() <= 5 || name.compare(name.size() - 5, 5, ".json") != 0)
                    continue;
                std::string full = chatDir + "/" + name;
                bool valid = false;
                nlohmann::json data = readJsonFile(full, &valid);
                if (valid && data.is_object() && data.contains("nodes") &&
                    data["nodes"].is_array() && data["nodes"].empty())
                    emptyFiles.push_back(full);
            }
            ::closedir(dir);
        }
        for (const auto &path : emptyFiles)
            ::remove(path.c_str());
    }
    catch (...)
    {
    }
    DATABASE database(dbPath);

    // 1) 迁移 API 设置到 /userdisk/.cheymin/ai_settings.json
    try
    {
        auto rows = database.select("api_settings").where("id", "default").execute();
        if (!rows.empty())
        {
            const auto &row = rows[0];
            nlohmann::json settings = {
                {"apiKey", asString(row, "api_key")},
                {"baseUrl", normalizeBaseUrl(asString(row, "base_url"))},
                {"modelName", asString(row, "model", "deepseek-chat")},
                {"maxTokens", std::stoi(asString(row, "max_tokens", "1000"))},
                {"temperature", std::stod(asString(row, "temperature", "0.7"))},
                {"topP", std::stod(asString(row, "top_p", "1.0"))},
                {"systemPrompt", asString(row, "system_prompt")},
            };
            writeJsonFile(settingsPath, settings);
            result["settings"] = true;
        }
    }
    catch (...)
    {
    }

    // 2) 迁移所有对话与节点
    try
    {
        auto conversations = database.select("conversations").order("updated_at", false).execute();
        for (const auto &conv : conversations)
        {
            std::string id = asString(conv, "id");
            if (id.empty())
                continue;
            std::string title = asString(conv, "title", "未命名对话");
            long long createdAt = 0;
            long long updatedAt = 0;
            try
            {
                createdAt = std::stoll(asString(conv, "created_at", "0"));
                updatedAt = std::stoll(asString(conv, "updated_at", "0"));
            }
            catch (...)
            {
                createdAt = updatedAt = nowSeconds();
            }

            auto rows = database.select("conversation_nodes").where("conversation_id", id).execute();
            nlohmann::json nodes = nlohmann::json::array();
            std::unordered_map<std::string, size_t> indexById;
            std::vector<std::string> parentIds;
            for (const auto &row : rows)
            {
                std::string nodeId = asString(row, "id");
                if (nodeId.empty())
                    continue;
                nlohmann::json node = {
                    {"id", nodeId},
                    {"role", std::stoi(asString(row, "role", "0"))},
                    {"content", asString(row, "content")},
                    {"parentId", asString(row, "parent_id")},
                    {"childIds", nlohmann::json::array()},
                    {"stopReason", std::stoi(asString(row, "stop_reason", "6"))},
                    {"timestamp", createdAt * 1000},
                };
                indexById[nodeId] = nodes.size();
                parentIds.push_back(node["parentId"].get<std::string>());
                nodes.push_back(node);
            }
            for (size_t i = 0; i < nodes.size(); ++i)
            {
                const std::string parentId = parentIds[i];
                if (!parentId.empty() && indexById.count(parentId))
                {
                    auto &children = nodes[indexById[parentId]]["childIds"];
                    children.push_back(nodes[i]["id"]);
                }
            }

            nlohmann::json conversation = {
                {"id", id},
                {"title", title},
                {"createdAt", createdAt},
                {"updatedAt", updatedAt},
                {"nodes", nodes},
            };
            writeJsonFile(conversationPath(id), conversation);
            result["conversations"] = result["conversations"].get<int>() + 1;
            result["nodes"] = result["nodes"].get<int>() + static_cast<int>(nodes.size());
        }
        result["migrated"] = true;
    }
    catch (...)
    {
        result["migrated"] = false;
    }

    // 3) 迁移完成后重命名旧数据库，避免重复提示迁移
    if (result["migrated"].get<bool>())
    {
        std::string backup = dbPath + ".migrated";
        ::remove(backup.c_str());
        if (::rename(dbPath.c_str(), backup.c_str()) == 0)
        {
            ::remove((dbPath + "-wal").c_str());
            ::remove((dbPath + "-shm").c_str());
        }
    }
    return result;
}

std::vector<ConversationInfo> ConversationManager::getConversationList()
{
    std::lock_guard<std::mutex> lock(dbMutex);
    ensureChatDir();
    std::vector<ConversationInfo> conversations;
    DIR *dir = ::opendir(chatDir.c_str());
    if (!dir)
        return conversations;
    try
    {
        struct dirent *entry = nullptr;
        while ((entry = ::readdir(dir)) != nullptr)
        {
            std::string name = entry->d_name;
            if (name.size() <= 5 || name.compare(name.size() - 5, 5, ".json") != 0)
                continue;
            std::string full = chatDir + "/" + name;
            try
            {
                bool ok = false;
                nlohmann::json data = readJsonFile(full, &ok);
                if (!ok || !data.is_object())
                    continue;
                std::string fallbackId = name.substr(0, name.size() - 5);
                std::string id = jsonString(data, "id", fallbackId);
                if (id.empty()) id = fallbackId;
                std::string title = jsonString(data, "title", "未命名对话");
                long long createdAt = jsonInt64(data, "createdAt", 0);
                long long updatedAt = jsonInt64(data, "updatedAt", createdAt);
                conversations.emplace_back(id, title, createdAt, updatedAt);
            }
            catch (...)
            {
                continue;
            }
        }
    }
    catch (...)
    {
    }
    ::closedir(dir);
    std::sort(conversations.begin(), conversations.end(),
              [](const ConversationInfo &a, const ConversationInfo &b)
              { return a.updatedAt > b.updatedAt; });
    return conversations;
}

void ConversationManager::createConversation(const std::string &title, std::string &outConversationId)
{
    std::lock_guard<std::mutex> lock(dbMutex);
    ensureChatDir();
    outConversationId = strUtils::randomId();
    long long now = nowSeconds();
    nlohmann::json conversation = {
        {"id", outConversationId},
        {"title", title},
        {"createdAt", now},
        {"updatedAt", now},
        {"nodes", nlohmann::json::array()},
    };
    writeJsonFile(conversationPath(outConversationId), conversation);
}

void ConversationManager::deleteConversation(const std::string &conversationId)
{
    std::lock_guard<std::mutex> lock(dbMutex);
    ::remove(conversationPath(conversationId).c_str());
}

void ConversationManager::updateConversationTitle(const std::string &conversationId, const std::string &title)
{
    std::lock_guard<std::mutex> lock(dbMutex);
    bool ok = false;
    nlohmann::json data = readJsonFile(conversationPath(conversationId), &ok);
    if (!ok || !data.is_object())
        return;
    data["title"] = title;
    writeJsonFile(conversationPath(conversationId), data);
}

void ConversationManager::saveConversation(const std::string &conversationId,
                                           const std::unordered_map<std::string, std::unique_ptr<ConversationNode>> &nodeMap)
{
    std::lock_guard<std::mutex> lock(dbMutex);
    bool ok = false;
    nlohmann::json data = readJsonFile(conversationPath(conversationId), &ok);
    if (!ok || !data.is_object())
    {
        data = {
            {"id", conversationId},
            {"title", "新对话"},
            {"createdAt", nowSeconds()},
        };
    }
    data["updatedAt"] = nowSeconds();
    nlohmann::json nodes = nlohmann::json::array();
    for (const auto &pair : nodeMap)
    {
        const auto &node = pair.second;
        if (!node)
            continue;
        nodes.push_back({
            {"id", node->id},
            {"role", static_cast<int>(node->role)},
            {"content", node->content},
            {"parentId", node->parentId},
            {"childIds", node->childIds},
            {"stopReason", static_cast<int>(node->stopReason)},
            {"timestamp", node->timestamp > 0 ? node->timestamp : nowMillis()},
        });
    }
    data["nodes"] = nodes;
    writeJsonFile(conversationPath(conversationId), data);
}

void ConversationManager::loadConversation(const std::string &conversationId,
                                           std::unordered_map<std::string, std::unique_ptr<ConversationNode>> &nodeMap,
                                           std::string &rootNodeId, std::string &leafNodeId)
{
    std::lock_guard<std::mutex> lock(dbMutex);
    nodeMap.clear();
    rootNodeId.clear();
    leafNodeId.clear();

    try
    {
        bool ok = false;
        nlohmann::json data = readJsonFile(conversationPath(conversationId), &ok);
        if (!ok || !data.is_object())
            return;
        if (!data.contains("nodes") || !data["nodes"].is_array())
            return;

        for (const auto &item : data["nodes"])
        {
            if (!item.is_object())
                continue;
            std::string nodeId = jsonString(item, "id", "");
            if (nodeId.empty())
                continue;
            std::string parentId = jsonString(item, "parentId", "");
            int role = jsonInt(item, "role", 0);
            std::string content = jsonString(item, "content", "");
            int stopReason = jsonInt(item, "stopReason", 6);
            long long timestamp = jsonInt64(item, "timestamp", nowMillis());

            auto node = std::make_unique<ConversationNode>(
                nodeId, static_cast<ConversationNode::ROLE>(role), content, parentId,
                static_cast<ConversationNode::STOP_REASON>(stopReason));
            node->timestamp = timestamp;
            if (item.contains("childIds") && item["childIds"].is_array())
            {
                for (const auto &child : item["childIds"])
                {
                    if (child.is_string())
                        node->childIds.push_back(child.get<std::string>());
                }
            }
            nodeMap[nodeId] = std::move(node);
            if (parentId.empty())
                rootNodeId = nodeId;
        }

        // 兼容没有保存 childIds 的旧 JSON：根据 parentId 重建
        for (const auto &pair : nodeMap)
        {
            const auto &node = pair.second;
            if (!node || node->parentId.empty())
                continue;
            auto parentIt = nodeMap.find(node->parentId);
            if (parentIt == nodeMap.end() || !parentIt->second)
                continue;
            auto &children = parentIt->second->childIds;
            if (std::find(children.begin(), children.end(), node->id) == children.end())
                children.push_back(node->id);
        }

        if (rootNodeId.empty() && !nodeMap.empty())
            rootNodeId = nodeMap.begin()->first;
        leafNodeId = rootNodeId;
        std::vector<std::string> visited;
        size_t guard = 0;
        while (!leafNodeId.empty() && nodeMap.count(leafNodeId) && guard++ < nodeMap.size() + 2)
        {
            if (std::find(visited.begin(), visited.end(), leafNodeId) != visited.end())
                break;
            visited.push_back(leafNodeId);
            const auto &children = nodeMap[leafNodeId]->childIds;
            if (children.empty())
                break;
            leafNodeId = children.back();
        }
    }
    catch (...)
    {
        nodeMap.clear();
        rootNodeId.clear();
        leafNodeId.clear();
    }
}

void ConversationManager::saveApiSettings(const std::string &apiKey, const std::string &baseUrl,
                                          const std::string &model, int maxTokens,
                                          double temperature, double topP, const std::string &systemPrompt)
{
    std::lock_guard<std::mutex> lock(dbMutex);
    nlohmann::json settings = {
        {"apiKey", apiKey},
        {"baseUrl", normalizeBaseUrl(baseUrl)},
        {"modelName", model},
        {"maxTokens", maxTokens},
        {"temperature", temperature},
        {"topP", topP},
        {"systemPrompt", systemPrompt},
    };
    writeJsonFile(settingsPath, settings);
}

void ConversationManager::loadApiSettings(std::string &apiKey, std::string &baseUrl,
                                          std::string &model, int &maxTokens,
                                          double &temperature, double &topP, std::string &systemPrompt)
{
    std::lock_guard<std::mutex> lock(dbMutex);
    bool ok = false;
    nlohmann::json data = readJsonFile(settingsPath, &ok);
    if (!ok || !data.is_object())
        return;
    if (data.contains("apiKey") && data["apiKey"].is_string())
        apiKey = data["apiKey"].get<std::string>();
    if (data.contains("baseUrl") && data["baseUrl"].is_string())
        baseUrl = normalizeBaseUrl(data["baseUrl"].get<std::string>());
    if (data.contains("modelName") && data["modelName"].is_string())
        model = data["modelName"].get<std::string>();
    else if (data.contains("model") && data["model"].is_string())
        model = data["model"].get<std::string>();
    if (data.contains("maxTokens") && data["maxTokens"].is_number_integer())
        maxTokens = data["maxTokens"].get<int>();
    if (data.contains("temperature") && data["temperature"].is_number())
        temperature = data["temperature"].get<double>();
    if (data.contains("topP") && data["topP"].is_number())
        topP = data["topP"].get<double>();
    if (data.contains("systemPrompt") && data["systemPrompt"].is_string())
        systemPrompt = data["systemPrompt"].get<std::string>();
}
