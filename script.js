(() => {
  const VIDEO_DB_NAME = "virtube-video-library";
  const VIDEO_DB_VERSION = 1;
  const VIDEO_STORE_NAME = "uploads";
  const PAGES = ["home", "trending", "liked", "history"];

  const feedEl = document.getElementById("feed");
  const watchEl = document.getElementById("watch");
  const searchInput = document.getElementById("searchInput");
  const searchClear = document.getElementById("searchClear");
  const videoUploadInput = document.getElementById("videoUpload");
  const uploadStatus = document.getElementById("uploadStatus");
  const sidebarRecommendationsEl = document.getElementById("sidebarRecommendations");
  const sidebarRecommendationListEl = document.getElementById("sidebarRecommendationList");
  const navItems = [...document.querySelectorAll(".nav-item")];
  const pageUrl = new URL(window.location.href);
  const isWatchPage = pageUrl.searchParams.has("video");
  const videos = [];

  const storage = {
    get(key, fallback) {
      try {
        const value = window.localStorage.getItem(key);
        return value === null ? fallback : JSON.parse(value);
      } catch {
        return fallback;
      }
    },
    set(key, value) {
      try {
        window.localStorage.setItem(key, JSON.stringify(value));
      } catch (error) {
        console.error(`Could not save ${key} in local storage:`, error);
      }
    }
  };

  const savedCounts = storage.get("counts", {});
  const counts = savedCounts && typeof savedCounts === "object" && !Array.isArray(savedCounts)
    ? savedCounts
    : {};
  const savedLiked = storage.get("liked", []);
  let liked = Array.isArray(savedLiked) ? savedLiked : [];
  const savedHistory = storage.get("history", []);
  let watchHistory = Array.isArray(savedHistory) ? savedHistory : [];
  let currentPage = PAGES.includes(pageUrl.searchParams.get("page"))
    ? pageUrl.searchParams.get("page")
    : "home";

  function hasConfirmedAge() {
    try {
      return window.sessionStorage.getItem("virtuetube-age-confirmed") === "yes";
    } catch (error) {
      console.error("Could not read the age confirmation:", error);
      return false;
    }
  }

  function showAgeGate() {
    if (hasConfirmedAge()) return;

    const dialog = document.createElement("dialog");
    dialog.className = "age-gate";
    dialog.setAttribute("aria-labelledby", "age-gate-title");
    dialog.setAttribute("aria-describedby", "age-gate-message");

    const title = document.createElement("h2");
    title.id = "age-gate-title";
    title.textContent = "Before you continue";

    const message = document.createElement("p");
    message.id = "age-gate-message";
    message.textContent = "Are you 18 or older? This page is not recommended for people under 18.";

    const actions = document.createElement("div");
    actions.className = "age-gate-actions";

    const yesButton = document.createElement("button");
    yesButton.type = "button";
    yesButton.textContent = "Yes, I'm 18 or older";
    yesButton.addEventListener("click", () => {
      try {
        window.sessionStorage.setItem("virtuetube-age-confirmed", "yes");
      } catch (error) {
        console.error("Could not save the age confirmation:", error);
      }
      dialog.close();
    });

    const noButton = document.createElement("button");
    noButton.type = "button";
    noButton.textContent = "No";
    noButton.addEventListener("click", () => window.location.replace("about:blank"));

    actions.append(yesButton, noButton);
    dialog.append(title, message, actions);
    dialog.addEventListener("cancel", (event) => event.preventDefault());
    document.body.appendChild(dialog);
    dialog.showModal();
  }

  function setUploadStatus(message, isError = false) {
    if (!uploadStatus) return;
    uploadStatus.textContent = message;
    uploadStatus.classList.toggle("is-error", isError);
  }

  function openVideoDatabase() {
    return new Promise((resolve, reject) => {
      if (!window.indexedDB) {
        reject(new Error("This browser does not support saved video uploads."));
        return;
      }

      const request = window.indexedDB.open(VIDEO_DB_NAME, VIDEO_DB_VERSION);
      request.onupgradeneeded = () => {
        const database = request.result;
        if (!database.objectStoreNames.contains(VIDEO_STORE_NAME)) {
          database.createObjectStore(VIDEO_STORE_NAME, { keyPath: "id" });
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error("Could not open the video library."));
    });
  }

  async function getUploadedVideos() {
    const database = await openVideoDatabase();
    return new Promise((resolve, reject) => {
      const transaction = database.transaction(VIDEO_STORE_NAME, "readonly");
      const request = transaction.objectStore(VIDEO_STORE_NAME).getAll();
      request.onerror = () => reject(request.error || new Error("Could not load uploaded videos."));
      transaction.oncomplete = () => {
        database.close();
        resolve(request.result);
      };
      transaction.onerror = () => {
        database.close();
        reject(transaction.error || new Error("Could not load uploaded videos."));
      };
      transaction.onabort = () => {
        database.close();
        reject(transaction.error || new Error("Loading uploaded videos was interrupted."));
      };
    });
  }

  async function saveUploadedVideo(video) {
    const database = await openVideoDatabase();
    return new Promise((resolve, reject) => {
      const transaction = database.transaction(VIDEO_STORE_NAME, "readwrite");
      transaction.objectStore(VIDEO_STORE_NAME).put(video);
      transaction.oncomplete = () => {
        database.close();
        resolve();
      };
      transaction.onerror = () => {
        database.close();
        reject(transaction.error || new Error("Could not save the uploaded video."));
      };
      transaction.onabort = () => {
        database.close();
        reject(transaction.error || new Error("Saving the uploaded video was interrupted."));
      };
    });
  }

  function formatDuration(seconds) {
    const total = Math.floor(seconds);
    const minutes = Math.floor(total / 60);
    const remainingSeconds = total % 60;
    if (minutes >= 60) {
      const hours = Math.floor(minutes / 60);
      return `${hours}:${String(minutes % 60).padStart(2, "0")}:${String(remainingSeconds).padStart(2, "0")}`;
    }
    return `${minutes}:${String(remainingSeconds).padStart(2, "0")}`;
  }

  function getVideoDuration(file) {
    return new Promise((resolve) => {
      const objectUrl = URL.createObjectURL(file);
      const video = document.createElement("video");
      video.preload = "metadata";
      video.onloadedmetadata = () => {
        const duration = Number.isFinite(video.duration) ? video.duration : 0;
        URL.revokeObjectURL(objectUrl);
        resolve(duration > 0 ? formatDuration(duration) : "Video");
      };
      video.onerror = () => {
        URL.revokeObjectURL(objectUrl);
        resolve("Video");
      };
      video.src = objectUrl;
    });
  }

  function formatCount(value) {
    const number = Number(value) || 0;
    if (number < 1000) return String(number);
    if (number < 1000000) return `${(number / 1000).toFixed(number >= 10000 ? 0 : 1)}K`;
    return `${(number / 1000000).toFixed(1)}M`;
  }

  function formatViews(value) {
    const number = Number(value) || 0;
    return `${formatCount(number)} ${number === 1 ? "view" : "views"}`;
  }

  function bump(video, field, amount) {
    counts[video.id] = counts[video.id] || { views: 0, likes: 0 };
    counts[video.id][field] = Number(counts[video.id][field] || 0) + amount;
    video[field] = Number(video[field] || 0) + amount;
    storage.set("counts", counts);
  }

  function getPageVideos(page) {
    if (page === "trending") {
      return [...videos].sort((a, b) => Number(b.views) - Number(a.views)).slice(0, 6);
    }
    if (page === "liked") {
      return videos.filter((video) => liked.includes(video.id));
    }
    if (page === "history") {
      return watchHistory
        .map((id) => videos.find((video) => video.id === id))
        .filter(Boolean);
    }
    return [...videos].sort((a, b) => Number(b.views) - Number(a.views));
  }

  function pageCopy(page) {
    const copy = {
      home: ["Home", "Browse the latest videos."],
      trending: ["Trending", "Popular videos, ranked by views."],
      liked: ["Liked videos", "Videos you have liked."],
      history: ["Watch history", "Videos you have watched recently."]
    };
    return copy[page] || copy.home;
  }

  function playIconSvg() {
    return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg>';
  }

  function goToVideo(video) {
    window.location.href = `index.html?video=${encodeURIComponent(video.id)}`;
  }

  function buildCard(video) {
    const card = document.createElement("div");
    card.className = "card";
    card.tabIndex = 0;
    card.setAttribute("role", "link");
    card.setAttribute("aria-label", video.title || "Untitled video");

    const thumb = document.createElement("div");
    thumb.className = "thumb";
    thumb.setAttribute("aria-hidden", "true");
    const play = document.createElement("div");
    play.className = "thumb-play";
    play.innerHTML = playIconSvg();
    const duration = document.createElement("span");
    duration.className = "thumb-duration";
    duration.textContent = video.duration || "Video";
    thumb.append(play, duration);
    if (video.thumb) thumb.style.backgroundImage = `url("${video.thumb}")`;

    const title = document.createElement("div");
    title.className = "card-title";
    title.textContent = video.title || "Untitled video";

    const meta = document.createElement("div");
    meta.className = "card-meta";
    const views = document.createElement("span");
    views.textContent = formatViews(video.views);
    const likesCount = document.createElement("span");
    likesCount.textContent = `${formatCount(video.likes)} likes`;
    meta.append(views, likesCount);
    card.append(thumb, title, meta);

    card.addEventListener("click", () => goToVideo(video));
    card.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        goToVideo(video);
      }
    });
    return card;
  }

  function render() {
    feedEl.replaceChildren();
    const [headingText, descriptionText] = pageCopy(currentPage);
    const heading = document.createElement("header");
    heading.className = "page-header";
    const title = document.createElement("h1");
    title.textContent = headingText;
    const description = document.createElement("p");
    description.textContent = descriptionText;
    heading.append(title, description);
    feedEl.appendChild(heading);

    const query = searchInput.value.trim().toLowerCase();
    const filteredVideos = getPageVideos(currentPage).filter((video) => {
      return !query || (video.title || "").toLowerCase().includes(query);
    });

    if (filteredVideos.length) {
      const section = document.createElement("section");
      section.className = "category";
      const sectionTitle = document.createElement("h2");
      sectionTitle.className = "category-header";
      sectionTitle.textContent = headingText;
      const grid = document.createElement("div");
      grid.className = "category-grid";
      filteredVideos.forEach((video) => grid.appendChild(buildCard(video)));
      section.append(sectionTitle, grid);
      feedEl.appendChild(section);
    } else {
      const empty = document.createElement("div");
      empty.className = "no-results";
      empty.textContent = query ? `No videos found for "${searchInput.value}".` : "Nothing here yet.";
      feedEl.appendChild(empty);
    }
  }

  function buildRecommendation(video) {
    const item = document.createElement("div");
    item.className = "sidebar-recommendation";
    item.tabIndex = 0;
    item.setAttribute("role", "link");
    item.setAttribute("aria-label", `Watch ${video.title || "Untitled video"}`);

    const thumb = document.createElement("div");
    thumb.className = "sidebar-rec-thumb";
    if (video.thumb) thumb.style.backgroundImage = `url("${video.thumb}")`;
    const copy = document.createElement("div");
    copy.className = "sidebar-rec-copy";
    const title = document.createElement("div");
    title.className = "sidebar-rec-title";
    title.textContent = video.title || "Untitled video";
    const meta = document.createElement("div");
    meta.className = "sidebar-rec-meta";
    meta.textContent = `${formatViews(video.views)} · ${video.duration || "Video"}`;
    copy.append(title, meta);
    item.append(thumb, copy);
    item.addEventListener("click", () => goToVideo(video));
    item.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        goToVideo(video);
      }
    });
    return item;
  }

  function showWatch(video) {
    document.title = `${video.title || "Video"} | VirTube`;
    feedEl.hidden = true;
    watchEl.hidden = false;
    sidebarRecommendationsEl.hidden = false;
    document.body.classList.add("is-watching");

    bump(video, "views", 1);
    watchHistory = [video.id, ...watchHistory.filter((id) => id !== video.id)].slice(0, 50);
    storage.set("history", watchHistory);

    watchEl.replaceChildren();
    const main = document.createElement("div");
    main.className = "watch-main";
    const playerBox = document.createElement("div");
    playerBox.className = "watch-player";
    const player = document.createElement("video");
    player.src = video.src;
    player.controls = true;
    player.playsInline = true;
    player.preload = "metadata";
    if (video.thumb) player.poster = video.thumb;
    playerBox.appendChild(player);

    const title = document.createElement("h1");
    title.className = "watch-title";
    title.textContent = video.title || "Untitled video";
    const actions = document.createElement("div");
    actions.className = "watch-actions";
    const views = document.createElement("span");
    views.className = "watch-views";
    const likeButton = document.createElement("button");
    likeButton.id = "likeBtn";
    likeButton.type = "button";
    actions.append(views, likeButton);
    main.append(playerBox, title, actions);
    watchEl.appendChild(main);

    function updateStats() {
      const isLiked = liked.includes(video.id);
      views.textContent = formatViews(video.views);
      likeButton.textContent = `${isLiked ? "♥ Liked" : "♡ Like"} · ${formatCount(video.likes)}`;
      likeButton.classList.toggle("is-liked", isLiked);
    }

    likeButton.addEventListener("click", () => {
      if (liked.includes(video.id)) {
        liked = liked.filter((id) => id !== video.id);
        bump(video, "likes", -1);
      } else {
        liked.push(video.id);
        bump(video, "likes", 1);
      }
      storage.set("liked", liked);
      updateStats();
    });
    updateStats();

    sidebarRecommendationListEl.replaceChildren();
    videos
      .filter((item) => item.id !== video.id)
      .sort((a, b) => Number(b.views) - Number(a.views))
      .slice(0, 8)
      .forEach((item) => sidebarRecommendationListEl.appendChild(buildRecommendation(item)));
  }

  function showFeed() {
    document.title = "VirTube";
    watchEl.replaceChildren();
    watchEl.hidden = true;
    sidebarRecommendationsEl.hidden = true;
    sidebarRecommendationListEl.replaceChildren();
    document.body.classList.remove("is-watching");
    feedEl.hidden = false;
    render();
  }

  function route() {
    if (isWatchPage) {
      const video = videos.find((item) => item.id === pageUrl.searchParams.get("video"));
      if (video) {
        showWatch(video);
      } else {
        window.location.replace("index.html");
      }
      return;
    }

    showFeed();
  }

  function goBackToFeed() {
    const params = new URLSearchParams();
    if (currentPage !== "home") params.set("page", currentPage);
    const query = searchInput.value.trim();
    if (query) params.set("search", query);
    window.location.href = `index.html${params.size ? `?${params}` : ""}`;
  }

  async function handleVideoUpload() {
    const file = videoUploadInput.files && videoUploadInput.files[0];
    videoUploadInput.value = "";
    if (!file) return;

    const validVideo = file.type.startsWith("video/")
      || /\.(mp4|webm|ogg|mov|m4v|avi|mkv)$/i.test(file.name);
    if (!validVideo) {
      setUploadStatus("Choose a video file to upload.", true);
      return;
    }

    setUploadStatus(`Saving ${file.name}…`);
    try {
      const savedVideo = {
        id: `upload-${window.crypto.randomUUID()}`,
        title: file.name.replace(/\.[^.]+$/, "") || "Untitled video",
        src: "",
        thumb: "",
        duration: await getVideoDuration(file),
        views: 0,
        likes: 0,
        file
      };
      await saveUploadedVideo(savedVideo);
      const video = { ...savedVideo, src: URL.createObjectURL(file) };
      delete video.file;
      videos.push(video);
      setUploadStatus(`“${video.title}” is ready to watch.`);
    } catch (error) {
      console.error("Video upload failed:", error);
      setUploadStatus(error.message || "Could not save this video in the browser.", true);
    }
  }

  searchInput.value = pageUrl.searchParams.get("search") || "";
  navItems.forEach((item) => {
    item.classList.toggle("is-active", item.dataset.page === currentPage);
  });
  searchInput.addEventListener("input", () => {
    if (!isWatchPage) render();
  });
  searchInput.addEventListener("keydown", (event) => {
    if (isWatchPage && event.key === "Enter") goBackToFeed();
  });
  searchClear.addEventListener("click", () => {
    searchInput.value = "";
    if (isWatchPage) {
      goBackToFeed();
    } else {
      render();
    }
    searchInput.focus();
  });
  navItems.forEach((item) => {
    item.addEventListener("click", () => {
      const params = new URLSearchParams();
      if (item.dataset.page !== "home") params.set("page", item.dataset.page);
      const query = searchInput.value.trim();
      if (query) params.set("search", query);
      window.location.href = `index.html${params.size ? `?${params}` : ""}`;
    });
  });

  async function initialize() {
    try {
      const uploadedVideos = await getUploadedVideos();
      uploadedVideos.forEach((video) => {
        if (!video || !video.id || !video.file || videos.some((item) => item.id === video.id)) return;
        const saved = counts[video.id];
        if (saved) {
          video.views = Number(video.views) + Number(saved.views || 0);
          video.likes = Number(video.likes) + Number(saved.likes || 0);
        }
        video.src = URL.createObjectURL(video.file);
        videos.push(video);
      });
    } catch (error) {
      console.error("Could not initialize the video library:", error);
      setUploadStatus("Saved uploads could not be loaded in this browser.", true);
    } finally {
      route();
    }
  }

  showAgeGate();
  initialize();
})();
