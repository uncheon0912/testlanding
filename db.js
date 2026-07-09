let _config = null;

async function loadConfig() {
  if (_config) return _config;
  let api = {}, file = {};
  try { const r = await fetch('/api/config'); if (r.ok) api = await r.json(); } catch(e) {}
  try { const r = await fetch('config/git_config.json'); if (r.ok) file = await r.json(); } catch(e) {}
  const apiTok = String(api.github_token || '').trim();
  const fileTok = String(file.github_token || '').trim();
  _config = {
    github_token: (apiTok && apiTok !== 'YOUR_GITHUB_TOKEN') ? apiTok : fileTok,
    github_owner: file.github_owner || '',
    github_repo: file.github_repo || '',
    data_file_path: file.data_file_path || 'data/posts.json',
    admin_password: api.admin_password || file.admin_password || 'admin1234'
  };
  return _config;
}

function encodeBase64(str) {
  return btoa(encodeURIComponent(str).replace(/%([0-9A-F]{2})/g, function(match, p1) {
    return String.fromCharCode(parseInt(p1, 16));
  }));
}

function decodeBase64(str) {
  const cleanStr = str.replace(/\s/g, '');
  return decodeURIComponent(atob(cleanStr).split('').map(function(c) {
    return '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2);
  }).join(''));
}

async function getPosts() {
  const cfg = await loadConfig();
  const token = String(cfg.github_token || '').trim().replace(/\s+/g, "");
  const owner = cfg.github_owner;
  const repo = cfg.github_repo;
  const path = cfg.data_file_path;

  if (token && owner && repo) {
    try {
      const url = `https://api.github.com/repos/${owner}/${repo}/contents/${path}`;
      const headers = {
        'Authorization': `token ${token}`,
        'Accept': 'application/vnd.github.v3+json'
      };
      const res = await fetch(url, { headers });
      if (res.ok) {
        const data = await res.json();
        const content = decodeBase64(data.content);
        const posts = JSON.parse(content);
        localStorage.setItem('git_posts_cache', JSON.stringify(posts));
        return posts;
      }
    } catch (e) {
      console.error("GitHub fetch failed", e);
    }
  }

  const local = localStorage.getItem('posts');
  if (local) {
    return JSON.parse(local);
  }
  const cached = localStorage.getItem('git_posts_cache');
  if (cached) {
    return JSON.parse(cached);
  }

  try {
    const res = await fetch('data/posts.json');
    if (res.ok) {
      const posts = await res.json();
      return posts;
    }
  } catch (e) {}

  return [];
}

async function getPost(id) {
  const posts = await getPosts();
  return posts.find(p => p.id === id) || null;
}

async function compressImage(file) {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        const MAX_WIDTH = 1000;
        let width = img.width;
        let height = img.height;

        if (width > MAX_WIDTH) {
          height = Math.round((height * MAX_WIDTH) / width);
          width = MAX_WIDTH;
        }

        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', 0.75));
      };
      img.src = e.target.result;
    };
    reader.readAsDataURL(file);
  });
}

async function uploadImage(file) {
  if (!file) return null;
  const cfg = await loadConfig();
  const token = String(cfg.github_token || '').trim().replace(/\s+/g, "");
  const owner = cfg.github_owner;
  const repo = cfg.github_repo;

  const compressedDataUrl = await compressImage(file);

  if (token && owner && repo) {
    const base64Data = compressedDataUrl.split(',')[1];
    const timestamp = Date.now();
    const cleanFileName = file.name.replace(/[^a-zA-Z0-9.-]/g, '_');
    const imagePath = `data/images/${timestamp}_${cleanFileName}`;
    const url = `https://api.github.com/repos/${owner}/${repo}/contents/${imagePath}`;

    const headers = {
      'Authorization': `token ${token}`,
      'Accept': 'application/vnd.github.v3+json',
      'Content-Type': 'application/json'
    };

    const body = {
      message: `feat: upload image ${cleanFileName}`,
      content: base64Data
    };

    const res = await fetch(url, {
      method: 'PUT',
      headers,
      body: JSON.stringify(body)
    });

    if (res.ok) {
      return `https://raw.githubusercontent.com/${owner}/${repo}/main/${imagePath}`;
    } else {
      const err = await res.json();
      console.error("Image upload failed, fallback to base64 Data URL", err);
      return compressedDataUrl;
    }
  }

  return compressedDataUrl;
}

async function savePost(post, imageFile) {
  const cfg = await loadConfig();
  const token = String(cfg.github_token || '').trim().replace(/\s+/g, "");
  const owner = cfg.github_owner;
  const repo = cfg.github_repo;
  const path = cfg.data_file_path;

  if (imageFile) {
    try {
      const imgUrl = await uploadImage(imageFile);
      if (imgUrl) {
        post.image = imgUrl;
      }
    } catch (e) {
      console.error("Image upload failed during save", e);
    }
  }

  let posts = await getPosts();
  if (post.id) {
    const idx = posts.findIndex(p => p.id === post.id);
    if (idx !== -1) {
      posts[idx] = { ...posts[idx], ...post, date: new Date().toISOString().split('T')[0] };
    }
  } else {
    post.id = Date.now().toString();
    post.date = new Date().toISOString().split('T')[0];
    posts.unshift(post);
  }

  if (token && owner && repo) {
    const url = `https://api.github.com/repos/${owner}/${repo}/contents/${path}`;
    const headers = {
      'Authorization': `token ${token}`,
      'Accept': 'application/vnd.github.v3+json',
      'Content-Type': 'application/json'
    };

    let sha = null;
    try {
      const getRes = await fetch(url, { headers });
      if (getRes.ok) {
        const data = await getRes.json();
        sha = data.sha;
      }
    } catch(e) {}

    const contentStr = JSON.stringify(posts, null, 2);
    const body = {
      message: post.id ? `feat: update post ${post.title}` : `feat: create post ${post.title}`,
      content: encodeBase64(contentStr)
    };
    if (sha) body.sha = sha;

    const putRes = await fetch(url, {
      method: 'PUT',
      headers,
      body: JSON.stringify(body)
    });

    if (!putRes.ok) {
      const errData = await putRes.json();
      throw new Error(errData.message || 'GitHub API PUT failed');
    }

    localStorage.setItem('git_posts_cache', JSON.stringify(posts));
  } else {
    localStorage.setItem('posts', JSON.stringify(posts));
  }
  return post;
}

async function deletePost(id) {
  const cfg = await loadConfig();
  const token = String(cfg.github_token || '').trim().replace(/\s+/g, "");
  const owner = cfg.github_owner;
  const repo = cfg.github_repo;
  const path = cfg.data_file_path;

  let posts = await getPosts();
  posts = posts.filter(p => p.id !== id);

  if (token && owner && repo) {
    const url = `https://api.github.com/repos/${owner}/${repo}/contents/${path}`;
    const headers = {
      'Authorization': `token ${token}`,
      'Accept': 'application/vnd.github.v3+json',
      'Content-Type': 'application/json'
    };

    let sha = null;
    try {
      const getRes = await fetch(url, { headers });
      if (getRes.ok) {
        const data = await getRes.json();
        sha = data.sha;
      }
    } catch(e) {}

    const contentStr = JSON.stringify(posts, null, 2);
    const body = {
      message: `feat: delete post ${id}`,
      content: encodeBase64(contentStr)
    };
    if (sha) body.sha = sha;

    const putRes = await fetch(url, {
      method: 'PUT',
      headers,
      body: JSON.stringify(body)
    });

    if (!putRes.ok) {
      const errData = await putRes.json();
      throw new Error(errData.message || 'GitHub API DELETE failed');
    }

    localStorage.setItem('git_posts_cache', JSON.stringify(posts));
  } else {
    localStorage.setItem('posts', JSON.stringify(posts));
  }
}

function isAdmin() {
  return sessionStorage.getItem('isAdmin') === 'true';
}

function requireAdmin() {
  if (!isAdmin()) {
    window.location.href = 'admin.html';
  }
}

function escapeHtml(text) {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function renderMarkdown(src) {
  if (!src) return "";
  let html = escapeHtml(src);

  html = html.replace(/```([\s\S]*?)```/g, (match, code) => {
    return `<pre class="bg-surface-container-high p-4 rounded-lg my-4 overflow-x-auto font-label-tabular text-sm"><code>${code.trim()}</code></pre>`;
  });

  html = html.replace(/`([^`\n]+)`/g, (match, code) => {
    return `<code class="bg-surface-container-high px-1.5 py-0.5 rounded font-label-tabular text-sm">${code}</code>`;
  });

  html = html.replace(/^(#{1,6})\s+(.+)$/gm, (match, hashes, content) => {
    const level = hashes.length;
    const sizeClass = level === 1 ? 'text-2xl font-bold my-4' : level === 2 ? 'text-xl font-bold my-3' : 'text-lg font-bold my-2';
    return `<h${level} class="${sizeClass}">${content}</h${level}>`;
  });

  html = html.replace(/^---\s*$/gm, '<hr class="my-6 border-outline-variant/30" />');

  html = html.replace(/^>\s+(.+)$/gm, '<blockquote class="border-l-4 border-primary pl-4 py-1 my-4 text-on-surface-variant italic">$1</blockquote>');

  html = html.replace(/\*\*([\s\S]+?)\*\*/g, '<strong>$1</strong>');
  html = html.replace(/\*([\s\S]+?)\*/g, '<em>$1</em>');
  html = html.replace(/~~([\s\S]+?)~~/g, '<del>$1</del>');

  html = html.replace(/^\s*[-*]\s+(.+)$/gm, '<li class="list-disc ml-6 my-1">$1</li>');
  html = html.replace(/^\s*\d+\.\s+(.+)$/gm, '<li class="list-decimal ml-6 my-1">$1</li>');

  html = html.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+|mailto:[^\s)]+)\)/g, '<a href="$2" class="text-primary hover:underline" target="_blank" rel="noopener noreferrer">$1</a>');

  const lines = html.split('\n');
  const processedLines = lines.map(line => {
    if (line.trim() === '') return '<br>';
    if (line.startsWith('<h') || line.startsWith('<pre') || line.startsWith('<blockquote') || line.startsWith('<hr') || line.startsWith('<li') || line.startsWith('<br')) {
      return line;
    }
    return `<p class="my-2">${line}</p>`;
  });

  return processedLines.join('\n');
}

function markdownToText(src) {
  if (!src) return "";
  let txt = src;
  txt = txt.replace(/^#{1,6}\s+/gm, '');
  txt = txt.replace(/\*\*([^*]+)\*\*/g, '$1');
  txt = txt.replace(/\*([^*]+)\*/g, '$1');
  txt = txt.replace(/~~([^~]+)~~/g, '$1');
  txt = txt.replace(/`([^`]+)`/g, '$1');
  txt = txt.replace(/```[\s\S]*?```/g, '');
  txt = txt.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1');
  txt = txt.replace(/^>\s+/gm, '');
  txt = txt.replace(/^\s*[-*\d+.]\s+/gm, '');
  return txt.replace(/\s+/g, ' ').trim();
}

window.db = {
  loadConfig,
  getPosts,
  getPost,
  savePost,
  deletePost,
  isAdmin,
  requireAdmin,
  renderMarkdown,
  markdownToText,
  uploadImage
};
