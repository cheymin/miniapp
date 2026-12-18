<template>
    <div>
        <div v-if="checking" class="wrapper center-box">
            <text class="hint">正在启动...</text>
        </div>

        <div v-else-if="locked" class="wrapper lock-screen">
            <image class="lock-bg" :src="bgUrl" :style="{ width: screenWidth + 'px', height: screenHeight + 'px' }" resize="cover" />
            <div class="lock-mask"></div>
            <div class="lock-left">
                <text class="lock-time-big">{{ clockTime }}</text>
                <text class="lock-date-big">{{ clockDate }}</text>
                <text class="lock-brand">PENTOOL · 安全锁定</text>
            </div>
            <div class="lock-card">
                <div class="lock-icon-wrap">
                    <image class="lock-icon" :src="lockIcon" />
                </div>
                <text class="lock-title">应用已锁定</text>
                <text class="lock-sub">验证密码后进入桌面</text>
                <text class="lock-unlock-btn" @click="unlock">输入密码解锁</text>
                <text class="lock-version">v{{ version }}</text>
            </div>
        </div>

        <div v-else class="wrapper">
            <div v-if="showStartupCover" class="startup-cover" :style="{ opacity: startupCoverOpacity }">
                <image class="startup-icon" :src="settingsIcon" :style="{ transform: 'scale(' + startupIconScale + ')' }"></image>
                <text class="startup-text">{{ startupStatusText }}</text>
            </div>

            <image v-if="bgUrl" class="desktop-image-bg" :src="bgUrl" resize="cover" />
            <div class="desktop-image-bg-overlay"></div>

            <slider class="desktop-slider" vertical="true" infinite="false" :index="sliderIndex" auto-play="false" :scrollable="!lockDesktop" show-indicators="false" @change="onSliderChange">
                <!-- 第 1 页：应用栏 -->
                <div class="page">
                    <scroller class="apps-h-scroller" scroll-direction="horizontal" show-scrollbar="false" over-scroll="160" over-fling="160">
                        <div class="h-app-list">
                            <div class="calculator-card">
                                <div class="calculator-inner">
                                    <div class="sys-title-row">
                                        <text class="sys-title">Pentool</text>
                                    </div>
                                    <text class="sys-version">{{ updateAvailable ? '发现新版本 v' + latestVersion : '桌面版本 ' + version }}</text>
                                    <div class="btn-update" @click="openApp('update')">
                                        <text class="btn-update-txt">检查更新</text>
                                    </div>
                                </div>
                            </div>
                            <div v-for="(app, index) in apps" :key="'app-' + app.key" class="h-app-item" @click="openApp(app.key)">
                                <image class="app-icon" :src="app.icon" resize="cover"></image>
                                <div v-if="app.key === 'update' && updateAvailable" class="app-badge"></div>
                                <text class="app-label">{{ app.name }}</text>
                            </div>
                            <div v-for="a in installedApps" :key="'inst-' + a.appid" class="h-app-item" @click="launchDeskApp(a)">
                                <image v-if="installedIcon(a)" class="app-icon" :src="installedIcon(a)" resize="cover"></image>
                                <div v-else class="app-icon desk-app-fb">
                                    <text class="desk-app-fb-txt">{{ installedGlyph(a) }}</text>
                                </div>
                                <text class="app-label">{{ a.name }}</text>
                            </div>
                        </div>
                    </scroller>
                </div>

                <!-- 第 2 页：消息与时钟 -->
                <div class="page">
                    <div class="screen2-container">
                        <div class="messages-section">
                            <scroller class="msg-list" over-scroll="20" over-fling="20">
                                <div class="msg-item" v-for="(msg, index) in desktopMessages" :key="'msg-' + index" @click="handleMessageClick(msg)">
                                    <div class="msg-icon-box" :style="{ backgroundColor: msg.color }">
                                        <text class="msg-icon-txt">{{ msg.icon }}</text>
                                    </div>
                                    <div class="msg-content">
                                        <div class="msg-title-row">
                                            <text class="msg-title">{{ msg.title }}</text>
                                            <text class="msg-time">{{ msg.time }}</text>
                                        </div>
                                        <text class="msg-desc" lines="1">{{ msg.desc }}</text>
                                    </div>
                                    <div v-if="msg.count && msg.count > 1" class="msg-count-dot">
                                        <text class="msg-count-txt">{{ msg.count > 99 ? '99+' : msg.count }}</text>
                                    </div>
                                </div>
                            </scroller>
                        </div>
                        <div class="clock-section">
                            <div class="clock-widget">
                                <text class="time-text">{{ clockTime }}</text>
                                <div class="date-row">
                                    <text class="date-text">{{ clockDate }}</text>
                                </div>
                                <div class="account-status-row" @click="openApp('appSettings')">
                                    <div class="account-status-avatar">
                                        <text class="account-status-avatar-txt">P</text>
                                    </div>
                                    <text class="account-status-name">Pentool</text>
                                    <text class="account-status-money">v{{ version }} · {{ batteryLabel }}</text>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>

                <!-- 第 3 页：播控中心 -->
                <div class="page">
                    <div class="media-card">
                        <image class="bg-image" resize="cover" :src="blurredBgImage" />
                        <div class="bg-overlay"></div>
                        <div class="media-content">
                            <div class="media-left">
                                <div class="info-area">
                                    <image class="cover" :src="coverUrl" @click="openCurrentPlayer" />
                                    <div class="text-area">
                                        <text class="song-title" lines="1">{{ nowPlaying ? nowPlaying.name : '听你想听的音乐' }}</text>
                                        <text class="song-subtitle" lines="1">{{ nowPlaying ? (nowPlaying.artist || '未知歌手') : '点击进入音乐选择歌曲' }}</text>
                                    </div>
                                </div>
                                <div class="progress-area">
                                    <seekbar class="audio-seekbar" :min="0" :max="normalizedAudioDuration || 1" :value="currentDisplayAudioTime"
                                        active-color="#d0bcff" background-color="rgba(255, 255, 255, 0.1)"
                                        :track-size="6" :handle-size="16" handle-color="#ffffff"
                                        @changing="onAudioSeekChanging" @change="onAudioSeekChange" />
                                    <div class="time-text-box">
                                        <text class="time-text-small">{{ formatMs(currentDisplayAudioTime) }}</text>
                                        <text class="time-text-small">{{ formatMs(normalizedAudioDuration) }}</text>
                                    </div>
                                </div>
                                <div class="control-area">
                                    <div class="btn-text-group">
                                        <text class="btn-text" @click="togglePlayMode">{{ playModeText }}</text>
                                    </div>
                                    <div class="btn-icon" @click="playPrev">
                                        <image class="btn-icon-img" :src="prevIcon" mode="aspectFit" />
                                    </div>
                                    <div class="btn-play" @click="togglePlayPause">
                                        <image class="btn-play-icon" :src="audioPlaying ? pauseIcon : playIcon" mode="aspectFit" />
                                    </div>
                                    <div class="btn-icon" @click="playNext">
                                        <image class="btn-icon-img btn-icon-img-next" :src="prevIcon" mode="aspectFit" />
                                    </div>
                                    <text class="btn-text" @click="openQueueDrawer">列表</text>
                                    <text class="btn-text" @click="openPlaylistDrawer">歌单</text>
                                </div>
                            </div>
                            <div class="media-right">
                                <div v-if="parsedLyrics.length === 0" class="lyric-mask empty-lyric">
                                    <text class="lyric-line">上滑 / 下滑切换桌面</text>
                                    <text class="lyric-line lyric-active" :style="statusStyle">{{ statusText }}</text>
                                    <text class="lyric-line">桌面后台播放引擎已就绪</text>
                                </div>
                                <div v-else class="lyric-mask">
                                    <div class="lyric-wrapper" :style="lyricTransform">
                                        <text v-for="(line, index) in parsedLyrics" :key="index" class="lyric-line" :class="[index === currentLyricIndex ? 'lyric-active' : '']">{{ line.text || ' ' }}</text>
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>

                    <!-- 播放队列抽屉 -->
                    <div v-if="showQueue" class="queue-overlay" :class="{ 'queue-overlay-show': drawerVisible }" @click="closeQueueDrawer">
                        <div class="queue-drawer" :class="{ 'queue-drawer-show': drawerVisible }" @click.stop>
                            <div class="queue-header">
                                <text class="queue-title">播放队列 ({{ playQueue.length }})</text>
                                <div class="queue-header-actions">
                                    <text class="queue-clear" @click="clearQueue">清空</text>
                                </div>
                            </div>
                            <scroller class="queue-scroll">
                                <div v-if="playQueue.length === 0" class="empty-state">
                                    <text class="empty-txt">队列为空，请去音乐 App 添加</text>
                                </div>
                                <div v-for="(qs, qi) in playQueue" :key="'q' + qi" class="queue-item" :class="{ 'queue-item-active': qi === queueIdx }" @click="jumpToQueue(qi)">
                                    <div class="queue-item-main">
                                        <text class="queue-item-txt">{{ qs.name || '未知歌曲' }}</text>
                                        <text class="queue-item-sub">{{ qs.artist || '未知歌手' }}</text>
                                    </div>
                                    <div class="queue-remove-btn" @click.stop="removeQueueItem(qi)">
                                        <text class="queue-remove-txt">移除</text>
                                    </div>
                                </div>
                            </scroller>
                        </div>
                    </div>

                    <!-- 歌单抽屉 -->
                    <div v-if="showPlaylistDrawer" class="pl-overlay" :class="{ 'pl-overlay-show': playlistDrawerVisible }" @click="closePlaylistDrawer">
                        <div class="pl-drawer" :class="{ 'pl-drawer-show': playlistDrawerVisible }" @click.stop>
                            <div v-if="playlistViewMode === 'list'" class="pl-view">
                                <div class="pl-header">
                                    <text class="pl-title">本地歌单 ({{ playlists.length }})</text>
                                    <div class="pl-header-actions">
                                        <text class="pl-create" @click="createPlaylistByInput">新建</text>
                                    </div>
                                </div>
                                <scroller class="pl-scroll">
                                    <div v-if="playlists.length === 0" class="pl-empty">
                                        <text class="pl-empty-txt">暂无歌单，点右上角「新建」</text>
                                    </div>
                                    <div v-for="(pl, pi) in playlists" :key="'pl' + pi" class="pl-item" @click="openPlaylistDetail(pl.id)">
                                        <div class="pl-item-main">
                                            <text class="pl-item-name">{{ pl.name || '未命名歌单' }}</text>
                                            <text class="pl-item-sub">{{ pl.songs.length }} 首歌曲</text>
                                        </div>
                                        <div class="pl-item-actions">
                                            <text class="pl-mng-btn" @click.stop="managePlaylist(pl.id)">管理</text>
                                        </div>
                                    </div>
                                </scroller>
                            </div>
                            <div v-else class="pl-view">
                                <div class="pl-header">
                                    <text class="pl-back" @click="closePlaylistDetail">‹ 返回</text>
                                    <text class="pl-title pl-title-detail">{{ activePlaylistName }}</text>
                                    <div class="pl-header-actions">
                                        <text class="pl-create" @click="addCurrentToPlaylist">加当前</text>
                                        <text class="pl-create" @click="playPlaylist(activePlaylistId, 0)">播放全部</text>
                                    </div>
                                </div>
                                <scroller class="pl-scroll">
                                    <div v-if="activePlaylistSongs.length === 0" class="pl-empty">
                                        <text class="pl-empty-txt">暂无歌曲，点右上角「加当前」添加</text>
                                    </div>
                                    <div v-for="(s, si) in activePlaylistSongs" :key="'s' + si" class="pl-song" @click="playPlaylistSong(activePlaylistId, si)">
                                        <div class="pl-song-main">
                                            <text class="pl-song-title">{{ s.name || '未知歌曲' }}</text>
                                            <text class="pl-song-sub">{{ s.artist || '未知歌手' }} · {{ formatMs((s.duration || 0) * 1000) }}</text>
                                        </div>
                                        <div class="pl-song-actions">
                                            <text class="pl-song-move" @click.stop="movePlaylistSong(si, -1)">上移</text>
                                            <text class="pl-song-move" @click.stop="movePlaylistSong(si, 1)">下移</text>
                                            <text class="pl-song-remove" @click.stop="removePlaylistSong(si)">移除</text>
                                        </div>
                                    </div>
                                </scroller>
                            </div>
                        </div>
                    </div>
                </div>
            </slider>

            <!-- 歌单管理弹窗 -->
            <div v-if="showPlaylistManageDialog" class="update-popup-overlay" @click="closePlaylistManageDialog">
                <div class="update-popup-card" @click.stop>
                    <text class="popup-title">管理歌单</text>
                    <text class="popup-desc">{{ playlistManageTargetName }}</text>
                    <div class="popup-actions">
                        <text class="popup-btn btn-later" @click="renamePlaylistByInput">重命名</text>
                        <text class="popup-btn btn-now" @click="askDeletePlaylist">删除</text>
                    </div>
                </div>
            </div>

            <!-- 删除歌单确认 -->
            <div v-if="showPlaylistDeleteDialog" class="update-popup-overlay" @click="cancelDeletePlaylist">
                <div class="update-popup-card" @click.stop>
                    <text class="popup-title">删除歌单</text>
                    <text class="popup-desc">确定删除「{{ playlistManageTargetName }}」？删除后不可恢复。</text>
                    <div class="popup-actions">
                        <text class="popup-btn btn-later" @click="cancelDeletePlaylist">取消</text>
                        <text class="popup-btn btn-now" @click="doDeletePlaylist">删除</text>
                    </div>
                </div>
            </div>
        </div>

        <ToastMessage />
    </div>
</template>

<style lang="less" scoped>
@import url('index.less');
</style>

<script>
import ToastMessage from '../../components/ToastMessage.vue';
import index from './index';
export default {
    ...index,
    components: {
        ToastMessage
    }
};
</script>
