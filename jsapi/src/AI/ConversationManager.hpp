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

#pragma once

#include <string>
#include <vector>
#include <memory>
#include <unordered_map>
#include <mutex>
#include <nlohmann/json.hpp>
#include "ConversationNode.hpp"
#include "ConversationInfo.hpp"

// 对话与配置统一使用 JSON 存储：
//   /userdisk/.cheymin/chat/<conversationId>.json  每个对话一个文件
//   /userdisk/.cheymin/ai_settings.json            API 密钥与模型参数
// 旧版 SQLite 数据库只用于一次性迁移，迁移后重命名为 .migrated。
class ConversationManager
{
private:
    std::string chatDir = "/userdisk/.cheymin/chat";
    std::string settingsPath = "/userdisk/.cheymin/ai_settings.json";
    std::string legacyDbPath = "/userdisk/database/langningchen-ai.db";
    mutable std::mutex dbMutex;

    std::string conversationPath(const std::string &conversationId) const;
    nlohmann::json readJsonFile(const std::string &path, bool *ok = nullptr) const;
    void writeJsonFile(const std::string &path, const nlohmann::json &data) const;
    void ensureChatDir() const;

public:
    ConversationManager();
    ~ConversationManager() = default;

    bool hasLegacyData() const;
    nlohmann::json migrateLegacy();

    std::vector<ConversationInfo> getConversationList();
    void createConversation(const std::string &title, std::string &outConversationId);
    void deleteConversation(const std::string &conversationId);
    void updateConversationTitle(const std::string &conversationId, const std::string &title);

    void saveConversation(const std::string &conversationId,
                          const std::unordered_map<std::string, std::unique_ptr<ConversationNode>> &nodeMap);
    void loadConversation(const std::string &conversationId,
                          std::unordered_map<std::string, std::unique_ptr<ConversationNode>> &nodeMap,
                          std::string &rootNodeId, std::string &leafNodeId);

    void saveApiSettings(const std::string &apiKey, const std::string &baseUrl,
                         const std::string &model, int maxTokens,
                         double temperature, double topP, const std::string &systemPrompt);
    void loadApiSettings(std::string &apiKey, std::string &baseUrl,
                         std::string &model, int &maxTokens,
                         double &temperature, double &topP, std::string &systemPrompt);
};
