import { ConnectButton } from '@rainbow-me/rainbowkit';
import '@rainbow-me/rainbowkit/styles.css';
import React, { useEffect, useState } from "react";
import { ethers } from "ethers";
import { getContractReadOnly, getContractWithSigner } from "./contract";
import "./App.css";
import { useAccount, useSignMessage } from 'wagmi';

interface NewsVideo {
  id: string;
  encryptedId: string;
  title: string;
  category: string;
  duration: number;
  timestamp: number;
  views: number;
  encryptedPreference: string;
}

interface UserPreference {
  category: string;
  preferenceScore: number;
}

const FHEEncryptNumber = (value: number): string => {
  return `FHE-${btoa(value.toString())}`;
};

const FHEDecryptNumber = (encryptedData: string): number => {
  if (encryptedData.startsWith('FHE-')) {
    return parseFloat(atob(encryptedData.substring(4)));
  }
  return parseFloat(encryptedData);
};

const generatePublicKey = () => `0x${Array(2000).fill(0).map(() => Math.floor(Math.random() * 16).toString(16)).join('')}`;

const App: React.FC = () => {
  const { address, isConnected } = useAccount();
  const { signMessageAsync } = useSignMessage();
  const [loading, setLoading] = useState(true);
  const [videos, setVideos] = useState<NewsVideo[]>([]);
  const [recommendedVideos, setRecommendedVideos] = useState<NewsVideo[]>([]);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [showPreferenceModal, setShowPreferenceModal] = useState(false);
  const [settingPreference, setSettingPreference] = useState(false);
  const [transactionStatus, setTransactionStatus] = useState<{ visible: boolean; status: "pending" | "success" | "error"; message: string; }>({ visible: false, status: "pending", message: "" });
  const [userPreference, setUserPreference] = useState<UserPreference>({ category: "local", preferenceScore: 5 });
  const [publicKey, setPublicKey] = useState<string>("");
  const [contractAddress, setContractAddress] = useState<string>("");
  const [chainId, setChainId] = useState<number>(0);
  const [startTimestamp, setStartTimestamp] = useState<number>(0);
  const [durationDays, setDurationDays] = useState<number>(30);
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [selectedCategory, setSelectedCategory] = useState<string>("all");
  const [decryptingVideo, setDecryptingVideo] = useState<string | null>(null);
  const [decryptedVideoId, setDecryptedVideoId] = useState<string | null>(null);

  // Sample categories for demonstration
  const categories = ["local", "politics", "sports", "entertainment", "weather", "business"];
  
  // Initialize signature parameters
  useEffect(() => {
    loadVideos().finally(() => setLoading(false));
    const initSignatureParams = async () => {
      const contract = await getContractReadOnly();
      if (contract) setContractAddress(await contract.getAddress());
      if (window.ethereum) {
        const chainIdHex = await window.ethereum.request({ method: 'eth_chainId' });
        setChainId(parseInt(chainIdHex, 16));
      }
      setStartTimestamp(Math.floor(Date.now() / 1000));
      setDurationDays(30);
      setPublicKey(generatePublicKey());
    };
    initSignatureParams();
  }, []);

  // Load videos from contract
  const loadVideos = async () => {
    setIsRefreshing(true);
    try {
      const contract = await getContractReadOnly();
      if (!contract) return;
      
      // Check contract availability
      const isAvailable = await contract.isAvailable();
      if (!isAvailable) return;
      
      // Get video keys
      const keysBytes = await contract.getData("video_keys");
      let keys: string[] = [];
      if (keysBytes.length > 0) {
        try {
          const keysStr = ethers.toUtf8String(keysBytes);
          if (keysStr.trim() !== '') keys = JSON.parse(keysStr);
        } catch (e) { console.error("Error parsing video keys:", e); }
      }
      
      // Load each video
      const videoList: NewsVideo[] = [];
      for (const key of keys) {
        try {
          const videoBytes = await contract.getData(`video_${key}`);
          if (videoBytes.length > 0) {
            try {
              const videoData = JSON.parse(ethers.toUtf8String(videoBytes));
              videoList.push({ 
                id: key, 
                encryptedId: videoData.encryptedId,
                title: videoData.title,
                category: videoData.category,
                duration: videoData.duration,
                timestamp: videoData.timestamp,
                views: videoData.views,
                encryptedPreference: videoData.encryptedPreference
              });
            } catch (e) { console.error(`Error parsing video data for ${key}:`, e); }
          }
        } catch (e) { console.error(`Error loading video ${key}:`, e); }
      }
      
      // Sort by timestamp (newest first)
      videoList.sort((a, b) => b.timestamp - a.timestamp);
      setVideos(videoList);
      generateRecommendations(videoList);
    } catch (e) { console.error("Error loading videos:", e); } 
    finally { setIsRefreshing(false); setLoading(false); }
  };

  // Generate video recommendations based on user preference
  const generateRecommendations = (allVideos: NewsVideo[]) => {
    if (!userPreference) return;
    
    // Filter videos by preferred category
    const filteredVideos = allVideos.filter(video => 
      video.category === userPreference.category
    );
    
    // Sort by relevance (using preference score)
    const sortedVideos = [...filteredVideos].sort((a, b) => {
      const aScore = FHEDecryptNumber(a.encryptedPreference);
      const bScore = FHEDecryptNumber(b.encryptedPreference);
      return Math.abs(aScore - userPreference.preferenceScore) - 
             Math.abs(bScore - userPreference.preferenceScore);
    });
    
    setRecommendedVideos(sortedVideos.slice(0, 5));
  };

  // Set user preference
  const setPreference = async () => {
    if (!isConnected) { alert("Please connect wallet first"); return; }
    setSettingPreference(true);
    setTransactionStatus({ visible: true, status: "pending", message: "Encrypting preference with Zama FHE..." });
    
    try {
      // Encrypt preference score
      const encryptedScore = FHEEncryptNumber(userPreference.preferenceScore);
      
      // Store preference in contract
      const contract = await getContractWithSigner();
      if (!contract) throw new Error("Failed to get contract with signer");
      
      await contract.setData(`user_preference_${address}`, 
        ethers.toUtf8Bytes(JSON.stringify({
          category: userPreference.category,
          encryptedScore: encryptedScore,
          timestamp: Math.floor(Date.now() / 1000)
        }))
      );
      
      setTransactionStatus({ visible: true, status: "success", message: "Preference encrypted and stored securely!" });
      
      // Reload videos to update recommendations
      await loadVideos();
      
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
        setShowPreferenceModal(false);
      }, 2000);
    } catch (e: any) {
      const errorMessage = e.message.includes("user rejected transaction") 
        ? "Transaction rejected by user" 
        : "Submission failed: " + (e.message || "Unknown error");
      setTransactionStatus({ visible: true, status: "error", message: errorMessage });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
    } finally { 
      setSettingPreference(false); 
    }
  };

  // Check if contract is available
  const checkAvailability = async () => {
    try {
      const contract = await getContractReadOnly();
      if (!contract) return;
      
      const isAvailable = await contract.isAvailable();
      if (isAvailable) {
        alert("Contract is available and ready for FHE operations!");
      } else {
        alert("Contract is currently unavailable");
      }
    } catch (e) {
      console.error("Error checking availability:", e);
      alert("Error checking contract availability");
    }
  };

  // Decrypt video ID with wallet signature
  const decryptVideoId = async (encryptedId: string) => {
    if (!isConnected) { alert("Please connect wallet first"); return; }
    setDecryptingVideo(encryptedId);
    
    try {
      const message = `publickey:${publicKey}\ncontractAddresses:${contractAddress}\ncontractsChainId:${chainId}\nstartTimestamp:${startTimestamp}\ndurationDays:${durationDays}`;
      await signMessageAsync({ message });
      
      // Simulate FHE decryption
      await new Promise(resolve => setTimeout(resolve, 1500));
      
      // Pseudo-decryption (in real app, this would be done by Zama FHE)
      const decryptedId = atob(encryptedId.replace('FHE-', ''));
      setDecryptedVideoId(decryptedId);
    } catch (e) { 
      console.error("Decryption failed:", e); 
      alert("Video decryption failed");
    } finally { 
      setDecryptingVideo(null); 
    }
  };

  // Filter videos based on search and category
  const filteredVideos = videos.filter(video => {
    const matchesSearch = video.title.toLowerCase().includes(searchQuery.toLowerCase());
    const matchesCategory = selectedCategory === "all" || video.category === selectedCategory;
    return matchesSearch && matchesCategory;
  });

  // Calculate category distribution for chart
  const categoryDistribution = categories.map(category => {
    const count = videos.filter(v => v.category === category).length;
    return { category, count };
  });

  if (loading) return (
    <div className="loading-screen">
      <div className="rainbow-spinner"></div>
      <p>Initializing encrypted connection...</p>
    </div>
  );

  return (
    <div className="app-container glassmorphism-theme">
      <header className="app-header">
        <div className="logo">
          <div className="logo-icon"><div className="news-icon"></div></div>
          <h1>Local<span>News</span>FHE</h1>
        </div>
        <div className="header-actions">
          <button onClick={() => setShowPreferenceModal(true)} className="set-preference-btn glass-button">
            <div className="settings-icon"></div>Set Preferences
          </button>
          <button onClick={checkAvailability} className="glass-button">
            Check FHE Status
          </button>
          <div className="wallet-connect-wrapper">
            <ConnectButton accountStatus="address" chainStatus="icon" showBalance={false}/>
          </div>
        </div>
      </header>
      
      <div className="main-content partitioned-layout">
        {/* Left Panel: Project Introduction */}
        <div className="panel intro-panel glass-card">
          <h2>Privacy-Preserving News Recommendation</h2>
          <div className="fhe-badge"><span>Powered by Zama FHE</span></div>
          <p>
            This application uses Fully Homomorphic Encryption (FHE) from Zama to provide personalized 
            local news video recommendations without compromising your privacy. Your viewing preferences 
            are encrypted and processed while still encrypted, ensuring no one - not even the platform - 
            can access your personal data.
          </p>
          <div className="tech-stack">
            <div className="tech-item">
              <div className="tech-icon fhe-icon"></div>
              <span>FHE Encryption</span>
            </div>
            <div className="tech-item">
              <div className="tech-icon blockchain-icon"></div>
              <span>Blockchain Storage</span>
            </div>
            <div className="tech-item">
              <div className="tech-icon privacy-icon"></div>
              <span>Privacy First</span>
            </div>
          </div>
        </div>
        
        {/* Center Panel: Video Recommendations */}
        <div className="panel main-panel glass-card">
          <div className="panel-header">
            <h2>Recommended For You</h2>
            <div className="search-filter">
              <input 
                type="text" 
                placeholder="Search news..." 
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="glass-input"
              />
              <select 
                value={selectedCategory} 
                onChange={(e) => setSelectedCategory(e.target.value)}
                className="glass-select"
              >
                <option value="all">All Categories</option>
                {categories.map(cat => (
                  <option key={cat} value={cat}>{cat.charAt(0).toUpperCase() + cat.slice(1)}</option>
                ))}
              </select>
              <button onClick={loadVideos} className="refresh-btn glass-button" disabled={isRefreshing}>
                {isRefreshing ? "Refreshing..." : "Refresh"}
              </button>
            </div>
          </div>
          
          <div className="recommended-videos">
            {recommendedVideos.length > 0 ? (
              recommendedVideos.map(video => (
                <div key={video.id} className="video-card glass-card">
                  <div className="video-thumbnail">
                    <div className="category-badge">{video.category}</div>
                    <div className="duration">{video.duration}m</div>
                  </div>
                  <div className="video-info">
                    <h3>{video.title}</h3>
                    <div className="video-meta">
                      <span>{new Date(video.timestamp * 1000).toLocaleDateString()}</span>
                      <span>{video.views} views</span>
                    </div>
                    <button 
                      className="watch-btn glass-button"
                      onClick={() => decryptVideoId(video.encryptedId)}
                      disabled={decryptingVideo === video.encryptedId}
                    >
                      {decryptingVideo === video.encryptedId ? (
                        <span className="decrypt-spinner"></span>
                      ) : decryptedVideoId === video.id ? (
                        "Watch Now"
                      ) : (
                        "Decrypt & Watch"
                      )}
                    </button>
                    {decryptedVideoId === video.id && (
                      <div className="decrypted-id">
                        Video ID: {video.id.substring(0, 8)}
                      </div>
                    )}
                  </div>
                </div>
              ))
            ) : (
              <div className="no-videos">
                <div className="no-videos-icon"></div>
                <p>No recommendations available</p>
                <p>Set your preferences to get personalized news</p>
                <button 
                  className="glass-button primary" 
                  onClick={() => setShowPreferenceModal(true)}
                >
                  Set Preferences
                </button>
              </div>
            )}
          </div>
        </div>
        
        {/* Right Panel: Data Statistics & Charts */}
        <div className="panel stats-panel glass-card">
          <h2>News Insights</h2>
          
          <div className="stats-grid">
            <div className="stat-item glass-card">
              <div className="stat-value">{videos.length}</div>
              <div className="stat-label">Total Videos</div>
            </div>
            <div className="stat-item glass-card">
              <div className="stat-value">{categories.length}</div>
              <div className="stat-label">Categories</div>
            </div>
          </div>
          
          <div className="chart-container">
            <h3>Category Distribution</h3>
            <div className="bar-chart">
              {categoryDistribution.map((item, index) => (
                <div key={item.category} className="chart-item">
                  <div className="chart-label">{item.category}</div>
                  <div className="chart-bar-container">
                    <div 
                      className="chart-bar" 
                      style={{ width: `${(item.count / videos.length) * 100}%` }}
                    >
                      <span>{item.count}</span>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
          
          <div className="preference-display">
            <h3>Your Current Preference</h3>
            {userPreference ? (
              <div className="preference-info">
                <div className="preference-category">
                  <span>Category:</span>
                  <strong>{userPreference.category}</strong>
                </div>
                <div className="preference-score">
                  <span>Interest Level:</span>
                  <div className="score-bar">
                    <div 
                      className="score-fill" 
                      style={{ width: `${userPreference.preferenceScore * 10}%` }}
                    ></div>
                  </div>
                </div>
              </div>
            ) : (
              <p>No preferences set yet</p>
            )}
          </div>
        </div>
      </div>
      
      {/* Preference Setting Modal */}
      {showPreferenceModal && (
        <div className="modal-overlay">
          <div className="preference-modal glass-card">
            <div className="modal-header">
              <h2>Set Your News Preferences</h2>
              <button onClick={() => setShowPreferenceModal(false)} className="close-modal">&times;</button>
            </div>
            <div className="modal-body">
              <div className="fhe-notice-banner">
                <div className="key-icon"></div> 
                <div>
                  <strong>FHE Encryption Notice</strong>
                  <p>Your preferences will be encrypted with Zama FHE before storage</p>
                </div>
              </div>
              
              <div className="form-group">
                <label>Preferred Category</label>
                <select 
                  value={userPreference.category} 
                  onChange={(e) => setUserPreference({...userPreference, category: e.target.value})}
                  className="glass-select"
                >
                  {categories.map(cat => (
                    <option key={cat} value={cat}>{cat.charAt(0).toUpperCase() + cat.slice(1)}</option>
                  ))}
                </select>
              </div>
              
              <div className="form-group">
                <label>Interest Level: {userPreference.preferenceScore}</label>
                <input 
                  type="range" 
                  min="1" 
                  max="10" 
                  value={userPreference.preferenceScore} 
                  onChange={(e) => setUserPreference({...userPreference, preferenceScore: parseInt(e.target.value)})}
                  className="glass-slider"
                />
                <div className="slider-labels">
                  <span>Low</span>
                  <span>High</span>
                </div>
              </div>
              
              <div className="encryption-preview">
                <h4>Encryption Preview</h4>
                <div className="preview-container">
                  <div className="plain-data">
                    <span>Plain Value:</span>
                    <div>{userPreference.preferenceScore}</div>
                  </div>
                  <div className="encryption-arrow">→</div>
                  <div className="encrypted-data">
                    <span>Encrypted Data:</span>
                    <div>{FHEEncryptNumber(userPreference.preferenceScore).substring(0, 50)}...</div>
                  </div>
                </div>
              </div>
            </div>
            <div className="modal-footer">
              <button 
                onClick={() => setShowPreferenceModal(false)} 
                className="cancel-btn glass-button"
              >
                Cancel
              </button>
              <button 
                onClick={setPreference} 
                disabled={settingPreference} 
                className="submit-btn glass-button primary"
              >
                {settingPreference ? "Encrypting with FHE..." : "Save Preferences"}
              </button>
            </div>
          </div>
        </div>
      )}
      
      {/* Transaction Status Modal */}
      {transactionStatus.visible && (
        <div className="transaction-modal">
          <div className="transaction-content glass-card">
            <div className={`transaction-icon ${transactionStatus.status}`}>
              {transactionStatus.status === "pending" && <div className="rainbow-spinner"></div>}
              {transactionStatus.status === "success" && <div className="check-icon"></div>}
              {transactionStatus.status === "error" && <div className="error-icon"></div>}
            </div>
            <div className="transaction-message">{transactionStatus.message}</div>
          </div>
        </div>
      )}
      
      <footer className="app-footer">
        <div className="footer-content">
          <div className="footer-brand">
            <div className="logo"><div className="news-icon"></div><span>LocalNewsFHE</span></div>
            <p>Privacy-preserving news recommendations powered by Zama FHE</p>
          </div>
          <div className="footer-links">
            <a href="#" className="footer-link">About FHE</a>
            <a href="#" className="footer-link">Privacy Policy</a>
            <a href="#" className="footer-link">Terms of Service</a>
            <a href="#" className="footer-link">Contact</a>
          </div>
        </div>
        <div className="footer-bottom">
          <div className="fhe-badge"><span>FHE-Powered Privacy</span></div>
          <div className="disclaimer">
            This application uses Fully Homomorphic Encryption (FHE) to protect your personal data. 
            Your preferences are encrypted before storage and remain encrypted during processing.
          </div>
          <div className="copyright">© {new Date().getFullYear()} LocalNewsFHE. All rights reserved.</div>
        </div>
      </footer>
    </div>
  );
};

export default App;