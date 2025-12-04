// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import { FHE, euint32, ebool } from "@fhevm/solidity/lib/FHE.sol";
import { SepoliaConfig } from "@fhevm/solidity/config/ZamaConfig.sol";

contract LocalNewsVideoFHE is SepoliaConfig {
    struct EncryptedUserPreference {
        uint256 userId;
        euint32 encryptedCategoryPref;   // Encrypted category preference
        euint32 encryptedLocationPref;   // Encrypted location preference
        euint32 encryptedWatchHistory;  // Encrypted watch history score
        uint256 lastUpdated;
    }
    
    struct EncryptedVideo {
        uint256 videoId;
        euint32 encryptedCategory;      // Encrypted video category
        euint32 encryptedLocation;     // Encrypted video location relevance
        euint32 encryptedPopularity;   // Encrypted video popularity score
        uint256 timestamp;
    }
    
    struct DecryptedRecommendation {
        uint256 videoId;
        uint32 relevanceScore;
        bool isRevealed;
    }

    uint256 public userCount;
    uint256 public videoCount;
    mapping(uint256 => EncryptedUserPreference) public userPreferences;
    mapping(uint256 => EncryptedVideo) public videos;
    mapping(uint256 => DecryptedRecommendation) public recommendations;
    
    mapping(uint256 => uint256) private requestToUserId;
    mapping(uint256 => uint256) private requestToVideoId;
    
    event PreferenceUpdated(uint256 indexed userId);
    event VideoAdded(uint256 indexed videoId);
    event RecommendationRequested(uint256 indexed userId);
    event RecommendationGenerated(uint256 indexed userId, uint256 videoId);
    
    modifier onlyUser(uint256 userId) {
        // Add user authorization logic
        _;
    }
    
    modifier onlyPublisher() {
        // Add publisher authorization logic
        _;
    }
    
    function updateUserPreferences(
        euint32 encryptedCategoryPref,
        euint32 encryptedLocationPref,
        euint32 encryptedWatchHistory
    ) public {
        userCount += 1;
        uint256 newId = userCount;
        
        userPreferences[newId] = EncryptedUserPreference({
            userId: newId,
            encryptedCategoryPref: encryptedCategoryPref,
            encryptedLocationPref: encryptedLocationPref,
            encryptedWatchHistory: encryptedWatchHistory,
            lastUpdated: block.timestamp
        });
        
        emit PreferenceUpdated(newId);
    }
    
    function addVideo(
        euint32 encryptedCategory,
        euint32 encryptedLocation,
        euint32 encryptedPopularity
    ) public onlyPublisher {
        videoCount += 1;
        uint256 newId = videoCount;
        
        videos[newId] = EncryptedVideo({
            videoId: newId,
            encryptedCategory: encryptedCategory,
            encryptedLocation: encryptedLocation,
            encryptedPopularity: encryptedPopularity,
            timestamp: block.timestamp
        });
        
        emit VideoAdded(newId);
    }
    
    function requestRecommendation(uint256 userId) public onlyUser(userId) {
        require(userPreferences[userId].userId != 0, "User not found");
        
        bytes32[] memory ciphertexts = new bytes32[](3);
        ciphertexts[0] = FHE.toBytes32(userPreferences[userId].encryptedCategoryPref);
        ciphertexts[1] = FHE.toBytes32(userPreferences[userId].encryptedLocationPref);
        ciphertexts[2] = FHE.toBytes32(userPreferences[userId].encryptedWatchHistory);
        
        uint256 reqId = FHE.requestDecryption(ciphertexts, this.generateRecommendation.selector);
        requestToUserId[reqId] = userId;
        
        emit RecommendationRequested(userId);
    }
    
    function generateRecommendation(
        uint256 requestId,
        bytes memory cleartexts,
        bytes memory proof
    ) public {
        uint256 userId = requestToUserId[requestId];
        require(userId != 0, "Invalid request");
        
        FHE.checkSignatures(requestId, cleartexts, proof);
        
        uint32[] memory userPrefs = abi.decode(cleartexts, (uint32[]));
        
        // Find best matching video (simplified)
        uint256 bestVideoId = 0;
        uint32 highestScore = 0;
        
        for (uint256 i = 1; i <= videoCount; i++) {
            uint32 categoryMatch = calculateMatchScore(
                userPrefs[0], 
                FHE.toBytes32(videos[i].encryptedCategory)
            );
            uint32 locationMatch = calculateMatchScore(
                userPrefs[1], 
                FHE.toBytes32(videos[i].encryptedLocation)
            );
            uint32 popularityScore = FHE.toBytes32(videos[i].encryptedPopularity);
            
            uint32 totalScore = categoryMatch + locationMatch + popularityScore;
            
            if (totalScore > highestScore) {
                highestScore = totalScore;
                bestVideoId = i;
            }
        }
        
        if (bestVideoId != 0) {
            recommendations[userId] = DecryptedRecommendation({
                videoId: bestVideoId,
                relevanceScore: highestScore,
                isRevealed: true
            });
            
            emit RecommendationGenerated(userId, bestVideoId);
        }
    }
    
    function calculateMatchScore(uint32 userPref, bytes32 encryptedVideoAttr) private pure returns (uint32) {
        // Simplified matching algorithm
        // In real implementation, use FHE operations
        return userPref * uint32(encryptedVideoAttr);
    }
    
    function getRecommendation(uint256 userId) public view returns (
        uint256 videoId,
        uint32 relevanceScore,
        bool isRevealed
    ) {
        DecryptedRecommendation storage r = recommendations[userId];
        return (r.videoId, r.relevanceScore, r.isRevealed);
    }
    
    function calculateCommunityTrends(euint32[] memory watchScores) public pure returns (euint32) {
        euint32 totalScore = FHE.asEuint32(0);
        for (uint i = 0; i < watchScores.length; i++) {
            totalScore = FHE.add(totalScore, watchScores[i]);
        }
        return FHE.div(totalScore, FHE.asEuint32(uint32(watchScores.length)));
    }
    
    function bytes32ToUint(bytes32 b) private pure returns (uint256) {
        return uint256(b);
    }
}